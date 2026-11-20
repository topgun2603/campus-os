import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/parent/parent_failure.dart';
import 'package:campus_os_mobile/src/parent/parent_models.dart';
import 'package:campus_os_mobile/src/parent/parent_providers.dart';
import 'package:campus_os_mobile/src/parent/parent_routes.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../learn_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';

/// The parent's detail screens and tabs (S3-MOB-06): attendance, results and
/// the report card, notices, fees and a child's fees, and the bus.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  final thursday = DateTime(2026, 10, 22, 9);

  Future<ProviderContainer> app(
    WidgetTester tester, {
    FakeParentGateway? parent,
    FakeCheckoutLauncher? checkout,
    FeedCondition feed = const FeedCondition(current: true),
    bool register = true,
  }) {
    phoneSized(tester);
    return pumpApp(
      tester,
      Flavor.parent,
      store: signedIn(),
      family: FakeFamilyGateway([kavya, arjun]),
      parent: parent ?? fullParent(),
      checkout: checkout,
      attendance: register ? kavyaRegister() : null,
      feed: feed,
    );
  }

  Future<void> go(WidgetTester tester, String path) async {
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push(path);
    await tester.pumpAndSettle();
  }

  Future<void> tab(WidgetTester tester, String id) async {
    await tester.tap(find.byKey(Key('nav-$id')));
    await tester.pumpAndSettle();
  }

  Future<void> tapOn(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  group('attendance', () {
    testWidgets('this month against last, the calendar, and what to note', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final semantics = tester.ensureSemantics();
        await app(tester);
        await go(tester, ParentPaths.attendance);
        final month = tester.widget<Text>(
          find.descendant(
            of: find.byKey(const Key('stat-month')),
            matching: find.text('93%'),
          ),
        );
        expect(month.data, '93%');
        expect(find.text('4/4'), findsOne);
        expect(find.text('October 2026'), findsOne);
        // The 2nd had no mark: drawn as not marked, never as present.
        expect(find.bySemanticsLabel('October 2: Not marked'), findsOne);
        expect(find.bySemanticsLabel('October 7: Absent'), findsOne);
        await tester.ensureVisible(find.text('Absent · Fever - mother called'));
        expect(find.text('Absent · Fever - mother called'), findsOne);
        expect(find.text('Late · Bus was late'), findsOne);
        semantics.dispose();
      });
    });

    testWidgets('back a month, and not past the first month held', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        final semantics = tester.ensureSemantics();
        await app(tester);
        await go(tester, ParentPaths.attendance);
        await tester.tap(find.byKey(const Key('month-back')));
        await tester.pumpAndSettle();
        expect(find.text('September 2026'), findsWidgets);
        expect(find.bySemanticsLabel('September 23: Absent'), findsOne);
        // September is the first month this phone holds: back stops there.
        await tester.tap(find.byKey(const Key('month-back')));
        await tester.pumpAndSettle();
        expect(
          tester.widget<Text>(find.byKey(const Key('month-label'))).data,
          'September 2026',
        );
        semantics.dispose();
      });
    });

    testWidgets('empty: what will appear, and when', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester, register: false);
        await go(tester, ParentPaths.attendance);
        expect(find.byKey(const ValueKey('state-empty')), findsOne);
        expect(find.text('No attendance for Kavya yet'), findsOne);
      });
    });

    for (final (name, feed, key) in [
      ('not shared', const FeedCondition(denied: true), 'state-noPermission'),
      ('offline', const FeedCondition(offline: true), 'state-offline'),
      ('failed', const FeedCondition(failed: true), 'state-error'),
      ('still arriving', const FeedCondition(), 'state-loading'),
    ]) {
      testWidgets('nothing on the phone yet: $name', (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, register: false, feed: feed);
          await go(tester, ParentPaths.attendance);
          expect(find.byKey(ValueKey(key)), findsOne);
        });
      });
    }

    testWidgets('offline with the register on the phone: shown, with when', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(
          tester,
          feed: FeedCondition(
            current: true,
            offline: true,
            savedAt: DateTime(2026, 10, 22, 8, 12),
          ),
        );
        await go(tester, ParentPaths.attendance);
        expect(
          find.text('Offline · showing what was saved at 8:12 AM'),
          findsOne,
        );
        expect(find.byKey(const Key('attendance-month')), findsOne);
      });
    });
  });

  group('results', () {
    testWidgets('the trend, then every exam, newest first', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await go(tester, ParentPaths.results);
        expect(find.text('Kavya is up 10% since Unit test 1'), findsOne);
        expect(find.text('Between 72% and 82% over 3 exams'), findsOne);
        final exams = tester
            .widgetList<Text>(
              find.descendant(
                of: find.byType(ListView).last,
                matching: find.byType(Text),
              ),
            )
            .map((t) => t.data)
            .where((d) => d == 'Term 2' || d == 'Term 1' || d == 'Unit test 1')
            .toList();
        expect(exams, ['Term 2', 'Term 1', 'Unit test 1']);
      });
    });

    testWidgets('a report card: subjects, grades, remarks and the change', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await go(tester, ParentPaths.results);
        await tapOn(tester, find.byKey(const ValueKey('exam-exam-Term 2')));
        expect(find.text('82%'), findsWidgets);
        // The total is a band of its own in the app's colour (S4-MOB-48).
        expect(find.byKey(const Key('report-total')), findsOne);
        expect(find.text('246 / 300', findRichText: true), findsOne);
        expect(find.text('Total marks'), findsOne);
        expect(
          find.bySemanticsLabel('Total marks: 246 of 300 marks'),
          findsOne,
        );
        expect(find.text('91 / 100'), findsOne);
        expect(find.text('A1'), findsOne);
        expect(find.text('“Careful, confident work.”'), findsOne);
        // Mathematics went from 74 to 91.
        expect(find.text('17%'), findsOne);
        await tester.ensureVisible(find.textContaining('Signed off by'));
        expect(
          find.textContaining(
            'Signed off by Mrs. Rao · Graded on CBSE 9-point',
          ),
          findsOne,
        );
      });
    });

    testWidgets('a report card for an exam this child did not sit', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await go(tester, ParentPaths.report('exam-nope'));
        expect(find.text('This report card is not available'), findsOne);
      });
    });

    for (final (name, failure, key) in [
      ('empty', null, 'state-empty'),
      ('not shared', ParentFailureKind.forbidden, 'state-noPermission'),
      ('offline', ParentFailureKind.offline, 'state-offline'),
      ('an error', ParentFailureKind.server, 'state-error'),
    ]) {
      testWidgets('results: $name', (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          final parent = failure == null
              ? FakeParentGateway(feesValue: familyFees())
              : (fullParent()..resultsFailure = ParentFailure(failure));
          await app(tester, parent: parent);
          await go(tester, ParentPaths.results);
          expect(find.byKey(ValueKey(key)), findsOne);
        });
      });
    }
  });

  group('notices', () {
    testWidgets('newest first, by day, with who posted', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await go(tester, ParentPaths.notices);
        expect(find.text('GRADE 8 · A ANNOUNCEMENTS'), findsOne);
        expect(find.text('Mrs. Rao · 4:05 PM'), findsOne);
        final first = tester.getTopLeft(
          find.byKey(const ValueKey('notice-n2')),
        );
        final second = tester.getTopLeft(
          find.byKey(const ValueKey('notice-n1')),
        );
        expect(first.dy, lessThan(second.dy));
      });
    });

    testWidgets('a withdrawn notice stays, as withdrawn', (tester) async {
      final board = NoticeBoard(
        notices: [
          Notice(
            id: 'w',
            channelId: 'c',
            channelName: 'School',
            author: 'Office',
            at: DateTime(2026, 10, 21, 10),
            withdrawn: true,
          ),
        ],
      );
      await withClock(Clock.fixed(thursday), () async {
        await app(tester, parent: fullParent()..board = board);
        await go(tester, ParentPaths.notices);
        expect(find.text('This message was withdrawn'), findsOne);
      });
    });

    testWidgets('empty', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester, parent: FakeParentGateway(feesValue: familyFees()));
        await go(tester, ParentPaths.notices);
        expect(find.text('No notices yet'), findsOne);
      });
    });

    testWidgets('loading', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester, parent: fullParent()..hang = true);
        await go(tester, ParentPaths.notices);
        expect(find.byKey(const Key('state-loading')), findsOne);
      });
    });

    testWidgets('not shared', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(
          tester,
          parent: fullParent()
            ..noticesFailure = const ParentFailure(ParentFailureKind.forbidden),
        );
        await go(tester, ParentPaths.notices);
        expect(find.byKey(const ValueKey('state-noPermission')), findsOne);
      });
    });
  });

  group('fees', () {
    testWidgets('the family, then each child', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await tab(tester, 'fees');
        expect(find.text('₹6,300 to pay'), findsOne);
        expect(find.text('Oldest bill 12 days late'), findsWidgets);
        expect(find.text('Paid ₹51,700 of ₹58,000 this year · 89%'), findsOne);
        expect(find.byKey(const ValueKey('fees-child-child-kavya')), findsOne);
        expect(find.text('Overdue'), findsOne);
      });
    });

    testWidgets('a child with no route to bills says so, and the total '
        'still stands', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await tab(tester, 'fees');
        await tapOn(
          tester,
          find.byKey(const ValueKey('fees-child-child-kavya')),
        );
        expect(find.text("Kavya's fees"), findsOne);
        expect(find.text('₹4,200'), findsWidgets);
        expect(find.text('Each bill will be listed here'), findsOne);
        await tester.ensureVisible(find.text('Receipts will be listed here'));
        expect(find.text('Receipts will be listed here'), findsOne);
      });
    });

    testWidgets('bills, receipts, and paying one bill', (tester) async {
      final checkout = FakeCheckoutLauncher();
      final parent = fullParent(withBills: true);
      await withClock(Clock.fixed(thursday), () async {
        await app(tester, parent: parent, checkout: checkout);
        await go(tester, ParentPaths.childFees('child-kavya'));
        expect(find.text('Term 2 tuition'), findsOne);
        expect(find.text('INV/2026-27/0142 · ₹4,200 due Nov 10'), findsOne);
        await tester.ensureVisible(find.byKey(const ValueKey('receipt-r1')));
        expect(find.textContaining('UPI'), findsOne);
        await tapOn(tester, find.byKey(const ValueKey('pay-inv-t2')));
        // The amount sheet, with the whole bill preselected.
        expect(find.text('How much to pay'), findsOne);
        expect(find.text('4200'), findsOne);
        await tapOn(tester, find.byKey(const ValueKey('pay-sheet-confirm')));
        expect(parent.started, ['inv-t2']);
        expect(parent.startedAmounts, [420000]);
        expect(
          checkout.opened.single.description,
          'Term 2 tuition · Kavya Iyer',
        );
        expect(
          checkout.opened.single.checkout.upiFirst,
          isTrue,
          reason: 'the UPI apps lead the checkout',
        );
        expect(find.byKey(const ValueKey('pay-done')), findsWidgets);
      });
    });

    group('paying part of a bill (S2-PAY-12)', () {
      Future<void> openSheet(WidgetTester tester) async {
        await go(tester, ParentPaths.childFees('child-kavya'));
        await tapOn(tester, find.byKey(const ValueKey('pay-inv-t2')));
      }

      Future<void> amount(WidgetTester tester, String text) async {
        await tester.enterText(
          find.byKey(const ValueKey('pay-sheet-amount')),
          text,
        );
        await tester.pumpAndSettle();
      }

      testWidgets('any amount from one rupee up to what is owed', (
        tester,
      ) async {
        final checkout = FakeCheckoutLauncher();
        final parent = fullParent(withBills: true);
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, parent: parent, checkout: checkout);
          await openSheet(tester);
          expect(find.text('Any amount from ₹1 to ₹4,200'), findsOne);
          await amount(tester, '1500');
          expect(find.text('Pay ₹1,500 with UPI'), findsOne);
          await tapOn(tester, find.byKey(const ValueKey('pay-sheet-confirm')));
          expect(parent.startedAmounts, [150000]);
          expect(checkout.opened.single.checkout.amountPaise, 150000);
          expect(
            find.text('₹1,500 paid. The receipt is on its way.'),
            findsWidgets,
          );
        });
      });

      testWidgets('zero, too little, too much and nonsense are refused '
          'before anything opens', (tester) async {
        final checkout = FakeCheckoutLauncher();
        final parent = fullParent(withBills: true);
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, parent: parent, checkout: checkout);
          await openSheet(tester);
          for (final (text, message) in [
            ('0', 'The smallest payment is ₹1.'),
            ('0.50', 'The smallest payment is ₹1.'),
            ('4200.01', 'That is more than the ₹4,200 left to pay.'),
            ('9000', 'That is more than the ₹4,200 left to pay.'),
            ('1.2.3', 'Enter rupees, like 1500 or 1500.50.'),
          ]) {
            await amount(tester, text);
            expect(find.text(message), findsOne, reason: text);
            await tester.tap(find.byKey(const ValueKey('pay-sheet-confirm')));
            await tester.pumpAndSettle();
          }
          expect(parent.started, isEmpty, reason: 'nothing was opened');
          expect(checkout.opened, isEmpty);
          // "Pay all" puts the whole amount back.
          await tapOn(tester, find.byKey(const ValueKey('pay-sheet-all')));
          expect(find.text('Pay ₹4,200 with UPI'), findsOne);
        });
      });

      testWidgets('closing the sheet opens nothing', (tester) async {
        final parent = fullParent(withBills: true);
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, parent: parent);
          await openSheet(tester);
          Navigator.of(
            tester.element(find.byKey(const ValueKey('pay-sheet-amount'))),
          ).pop();
          await tester.pumpAndSettle();
          expect(find.text('How much to pay'), findsNothing);
          expect(parent.started, isEmpty);
        });
      });

      testWidgets('a payment in progress is shown, and what it holds is not '
          'offered again', (tester) async {
        final parent = fullParent(withBills: true)
          ..inProgressValue = {'child-kavya': kavyaInProgress()};
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, parent: parent);
          await go(tester, ParentPaths.childFees('child-kavya'));
          expect(find.byKey(const Key('in-progress')), findsOne);
          expect(find.byKey(const ValueKey('in-progress-p-open')), findsOne);
          expect(find.textContaining('Started 8:40'), findsOne);
          // The bill's button offers what is left: ₹4,200 less ₹1,000.
          expect(
            find.descendant(
              of: find.byKey(const ValueKey('pay-inv-t2')),
              matching: find.text('Pay ₹3,200'),
            ),
            findsOne,
          );
          await tapOn(tester, find.byKey(const ValueKey('pay-inv-t2')));
          expect(find.text('Left to pay: ₹3,200'), findsOne);
          expect(find.byKey(const ValueKey('pay-sheet-in-progress')), findsOne);
          await amount(tester, '3500');
          expect(
            find.text('That is more than the ₹3,200 left to pay.'),
            findsOne,
          );
        });
      });

      testWidgets('with all of a bill in progress there is nothing to start', (
        tester,
      ) async {
        final parent = fullParent(withBills: true)
          ..inProgressValue = {
            'child-kavya': [
              PaymentInProgress(
                id: 'p-all',
                invoiceId: 'inv-t2',
                invoiceTitle: 'Term 2 tuition',
                amount: rupees(4200),
                method: 'upi',
                startedAt: DateTime(2026, 10, 22, 8, 50),
                holdsUntil: DateTime(2026, 10, 22, 9, 20),
              ),
            ],
          };
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, parent: parent);
          await go(tester, ParentPaths.childFees('child-kavya'));
          expect(find.byKey(const ValueKey('pay-inv-t2')), findsNothing);
          expect(find.byKey(const ValueKey('pay-held-inv-t2')), findsWidgets);
        });
      });

      testWidgets('nothing in progress: no section at all', (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          await app(tester, parent: fullParent(withBills: true));
          await go(tester, ParentPaths.childFees('child-kavya'));
          expect(find.byKey(const Key('in-progress')), findsNothing);
          expect(find.text('In progress'), findsNothing);
        });
      });

      for (final (name, kind, key) in [
        ('offline', ParentFailureKind.offline, 'pay-offline'),
        ('refused', ParentFailureKind.forbidden, 'pay-forbidden'),
        ('more than is left', ParentFailureKind.notPayable, 'pay-not-payable'),
        ('already paid', ParentFailureKind.alreadyPaid, 'pay-already'),
        ('an error', ParentFailureKind.server, 'pay-error'),
      ]) {
        testWidgets('the server says $name', (tester) async {
          final checkout = FakeCheckoutLauncher();
          final parent = fullParent(withBills: true)
            ..startFailure = ParentFailure(kind);
          await withClock(Clock.fixed(thursday), () async {
            await app(tester, parent: parent, checkout: checkout);
            await openSheet(tester);
            await tapOn(
              tester,
              find.byKey(const ValueKey('pay-sheet-confirm')),
            );
            expect(find.byKey(ValueKey(key)), findsWidgets);
            expect(checkout.opened, isEmpty, reason: 'no UPI app was opened');
          });
        });
      }
    });

    testWidgets("another family's child is not allowed", (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester);
        await go(tester, ParentPaths.childFees('someone-else'));
        expect(find.byKey(const ValueKey('state-noPermission')), findsOne);
      });
    });

    testWidgets('the tab loading', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await app(tester, parent: fullParent()..hang = true);
        await tab(tester, 'fees');
        expect(find.byKey(const Key('state-loading')), findsOne);
      });
    });

    for (final (name, failure, key) in [
      ('not shared', ParentFailureKind.forbidden, 'state-noPermission'),
      ('offline', ParentFailureKind.offline, 'state-offline'),
      ('an error', ParentFailureKind.server, 'state-error'),
    ]) {
      testWidgets('the tab $name', (tester) async {
        await withClock(Clock.fixed(thursday), () async {
          await app(
            tester,
            parent: fullParent()..feesFailure = ParentFailure(failure),
          );
          await tab(tester, 'fees');
          expect(
            find.descendant(
              of: find.byKey(const Key('fees-tab')),
              matching: find.byKey(ValueKey(key)),
            ),
            findsOne,
          );
        });
      });
    }
  });

  // The live tab itself is test/parent/bus_tab_test.dart (S4-MOB-17).
  testWidgets('the bus tab says plainly when a child rides no route', (
    tester,
  ) async {
    await withClock(Clock.fixed(thursday), () async {
      await app(tester);
      await tab(tester, 'bus');
      expect(find.text('Kavya is not on a bus route'), findsOne);
      expect(find.text('Live bus tracking is on its way'), findsNothing);
    });
  });
}
