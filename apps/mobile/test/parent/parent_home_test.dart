import 'package:ai_school_mobile_core/flavor.dart';
import 'package:ai_school_mobile_core/learn/checkout.dart';
import 'package:ai_school_mobile/src/parent/homework_due.dart';
import 'package:ai_school_mobile/src/parent/parent_models.dart';
import 'package:ai_school_mobile_core/parent/parent_failure.dart';
import 'package:ai_school_mobile/src/parent/parent_providers.dart';
import 'package:ai_school_mobile_core/store.dart';
import 'package:clock/clock.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../learn_fakes.dart';
import '../parent_fakes.dart';
import '../support.dart';

/// The parent's home (S3-MOB-06): four answers about the selected child -
/// attendance, fees, results, messages - in every state each can be in.
void main() {
  MemoryKeyValueStore signedIn() =>
      MemoryKeyValueStore({StoreKeys.session: storedSession()});

  /// Thursday 22 October 2026, nine in the morning.
  final thursday = DateTime(2026, 10, 22, 9);

  Future<ProviderContainer> home(
    WidgetTester tester, {
    FakeParentGateway? parent,
    FakeCheckoutLauncher? checkout,
    FeedCondition feed = const FeedCondition(current: true),
    bool register = true,
  }) async {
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

  /// Brings [finder] on screen and taps it: a phone shows two cards at a
  /// time, and a tap off screen lands on whatever is there instead.
  Future<void> tapOn(WidgetTester tester, Finder finder) async {
    await tester.ensureVisible(finder);
    await tester.pumpAndSettle();
    await tester.tap(finder);
    await tester.pumpAndSettle();
  }

  Future<void> scrollTo(WidgetTester tester, Finder finder) async {
    await tester.dragUntilVisible(
      finder,
      find.byKey(const Key('parent-home')),
      const Offset(0, -240),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('the four answers about the selected child, in words', (
    tester,
  ) async {
    await withClock(Clock.fixed(thursday), () async {
      await home(tester);
      expect(find.text('Kavya was at school every day this week'), findsOne);
      expect(
        find.text('4 of 4 days at school · 93% this month (last month 91%)'),
        findsOne,
      );
      expect(find.text('₹4,200 to pay for Kavya'), findsOne);
      await scrollTo(tester, find.byKey(const Key('insight-results')));
      expect(find.text('Kavya scored 82% in Term 2'), findsOne);
      expect(
        find.text('Strongest in Mathematics (A1) · Term 1 was 76%'),
        findsOne,
      );
      await scrollTo(tester, find.byKey(const Key('insight-messages')));
      expect(find.text('3 unread messages'), findsOne);
    });
  });

  testWidgets('switching child switches every answer', (tester) async {
    await withClock(Clock.fixed(thursday), () async {
      await home(tester);
      await tester.tap(find.byKey(const ValueKey('child-chip-child-arjun')));
      await tester.pumpAndSettle();
      expect(find.text('No attendance for Arjun yet'), findsOne);
      expect(find.text('₹2,100 overdue for Arjun'), findsOne);
      expect(find.text('Oldest bill 12 days late · 1 bill'), findsOne);
      await scrollTo(tester, find.byKey(const Key('insight-results')));
      expect(find.text('No results for Arjun yet'), findsOne);
      expect(find.textContaining('Kavya'), findsNothing);
    });
  });

  testWidgets('a child who owes nothing is said to be paid up', (tester) async {
    await withClock(Clock.fixed(thursday), () async {
      await home(
        tester,
        parent: fullParent()..feesValue = familyFees(kavyaOwes: false),
      );
      expect(find.text("Kavya's fees are paid up"), findsOne);
      expect(find.byKey(const ValueKey('pay-child-kavya')), findsNothing);
    });
  });

  testWidgets('only the part past its date is called overdue', (tester) async {
    // Seen on the phone: ₹4,200 late and ₹4,200 due next month read as
    // "₹8,400 overdue", and every bill ever raised counted as owed.
    Invoice bill(String id, int rupeesOwed, DateTime due) => Invoice(
      id: id,
      studentId: 'child-kavya',
      number: id,
      title: id,
      net: rupees(rupeesOwed),
      paid: rupees(0),
      owed: rupees(rupeesOwed),
      dueOn: due,
      status: InvoiceStatus.due,
    );
    final fees = familyFees();
    await withClock(Clock.fixed(thursday), () async {
      await home(
        tester,
        parent: fullParent()
          ..feesValue = FeesOverview(
            dues: [
              ChildDues(
                studentId: 'child-kavya',
                studentName: 'Kavya Iyer',
                outstanding: rupees(8400),
                overdueDays: 42,
                invoices: 3,
              ),
            ],
            billed: fees.billed,
            collected: fees.collected,
            outstanding: rupees(8400),
            collectedPercent: fees.collectedPercent,
            invoiceCount: 3,
            academicYear: fees.academicYear,
          )
          ..invoicesValue = {
            'child-kavya': [
              bill('late', 4200, DateTime(2026, 9, 10)),
              bill('next', 4200, DateTime(2026, 11, 10)),
              ...kavyaInvoices().where((i) => !i.payable),
            ],
          },
      );
      await tester.pumpAndSettle();
      expect(find.text('₹4,200 overdue for Kavya'), findsOne);
      expect(
        find.text('Oldest bill 42 days late · ₹8,400 in all · 2 bills'),
        findsOne,
      );
    });
  });

  group('paying from the home', () {
    testWidgets('with no route to the bills, it says so and charges nothing', (
      tester,
    ) async {
      final checkout = FakeCheckoutLauncher();
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, checkout: checkout);
        await tapOn(tester, find.byKey(const ValueKey('pay-child-kavya')));
        expect(find.byKey(const ValueKey('pay-unavailable')), findsOne);
        expect(find.text('Paying in the app is coming soon'), findsOne);
        expect(checkout.opened, isEmpty);
      });
    });

    testWidgets("today's API refuses a parent: the button gives way to why", (
      tester,
    ) async {
      final checkout = FakeCheckoutLauncher();
      final parent = fullParent(withBills: true)
        ..startFailure = const ParentFailure(ParentFailureKind.forbidden);
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent, checkout: checkout);
        await tapOn(tester, find.byKey(const ValueKey('pay-child-kavya')));
        expect(parent.started, ['inv-t2']);
        expect(find.byKey(const ValueKey('pay-forbidden')), findsOne);
        expect(find.text('Paying in the app is not switched on yet'), findsOne);
        expect(find.byKey(const ValueKey('pay-child-kavya')), findsNothing);
        expect(checkout.opened, isEmpty);
      });
    });

    testWidgets('the oldest bill, through the aggregator, paid on the '
        "server's word", (tester) async {
      final checkout = FakeCheckoutLauncher();
      final parent = fullParent(withBills: true);
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent, checkout: checkout);
        final before = parent.feesCalls;
        await tapOn(tester, find.byKey(const ValueKey('pay-child-kavya')));
        expect(parent.started, ['inv-t2']);
        expect(checkout.opened.single.checkout.orderId, 'order_inv-t2');
        expect(
          checkout.opened.single.description,
          'Term 2 tuition · Kavya Iyer',
        );
        expect(find.byKey(const ValueKey('pay-done')), findsOne);
        // The family's figures are fetched again: the server's, not ours.
        expect(parent.feesCalls, greaterThan(before));
      });
    });

    testWidgets('a sheet that says paid before the bank does waits, and asks '
        'again', (tester) async {
      final parent = fullParent(withBills: true)
        ..statuses = [PaymentStatus.pending];
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent);
        await tapOn(tester, find.byKey(const ValueKey('pay-child-kavya')));
        expect(find.byKey(const ValueKey('pay-awaiting')), findsOne);
        parent.statuses = [PaymentStatus.succeeded];
        parent.statusCalls = 0;
        await tapOn(tester, find.text('Check again'));
        expect(find.byKey(const ValueKey('pay-done')), findsOne);
      });
    });

    testWidgets('closed without paying: no money taken, try again', (
      tester,
    ) async {
      final checkout = FakeCheckoutLauncher()
        ..outcome = CheckoutOutcome.dismissed;
      final parent = fullParent(withBills: true)
        ..statuses = [PaymentStatus.pending];
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent, checkout: checkout);
        await tapOn(tester, find.byKey(const ValueKey('pay-child-kavya')));
        expect(find.byKey(const ValueKey('pay-not-paid')), findsOne);
        expect(find.byKey(const ValueKey('pay-child-kavya')), findsOne);
      });
    });

    testWidgets('offline: nothing queued, nothing charged', (tester) async {
      final parent = fullParent(withBills: true)
        ..startFailure = const ParentFailure(ParentFailureKind.offline);
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent);
        await tapOn(tester, find.byKey(const ValueKey('pay-child-kavya')));
        expect(find.byKey(const ValueKey('pay-offline')), findsOne);
      });
    });
  });

  group('the child’s day (S3-MOB-25)', () {
    DayLesson period(String subject, int from) => DayLesson(
      periodName: 'P',
      startsAt: from,
      endsAt: from + 40,
      subjectName: subject,
    );

    FakeParentGateway withDay(ChildDay day) =>
        fullParent()..days = {'child-kavya': day};

    final today = DateTime(2026, 10, 22);

    testWidgets('lessons today, and where the day starts and ends', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          parent: withDay(
            ChildDay(
              date: today,
              lessons: [period('Science', 580), period('Mathematics', 520)],
              entries: const [],
            ),
          ),
        );
        await scrollTo(tester, find.byKey(const Key('insight-day')));
        expect(find.text('Kavya has 2 lessons today'), findsOne);
        expect(find.text('08:40 to 10:20 · starts with Mathematics'), findsOne);
      });
    });

    testWidgets('a holiday is said in place of the lessons', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          parent: withDay(
            ChildDay(
              date: today,
              lessons: const [],
              entries: const [
                DayCalendarEntry(title: 'Diwali', schoolClosed: true),
              ],
            ),
          ),
        );
        await scrollTo(tester, find.byKey(const Key('insight-day')));
        expect(find.text('No school today: Diwali'), findsOne);
        expect(find.textContaining('has 1 lesson'), findsNothing);
        expect(find.text('Kavya has no lessons today.'), findsOne);
      });
    });

    testWidgets('an event is said beside the lessons', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          parent: withDay(
            ChildDay(
              date: today,
              lessons: [period('Art', 520)],
              entries: const [
                DayCalendarEntry(title: 'Sports Day', schoolClosed: false),
              ],
            ),
          ),
        );
        await scrollTo(tester, find.byKey(const Key('insight-day')));
        expect(find.text('Kavya has 1 lesson today'), findsOne);
        expect(find.textContaining('Also today: Sports Day'), findsOne);
      });
    });

    testWidgets('empty: nothing on the timetable', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(tester);
        await scrollTo(tester, find.byKey(const Key('insight-day')));
        expect(find.text('No lessons for Kavya today'), findsOne);
      });
    });

    testWidgets('loading: a skeleton in the card’s own frame', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: fullParent()..hang = true);
        await scrollTo(tester, find.byKey(const Key('day-loading')));
        expect(find.byKey(const Key('day-loading')), findsOne);
        expect(find.byKey(const Key('insight-day')), findsNothing);
      });
    });

    testWidgets('offline with nothing saved says so and retries', (
      tester,
    ) async {
      final parent = fullParent()
        ..dayFailure = const ParentFailure(ParentFailureKind.offline);
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent);
        await scrollTo(tester, find.byKey(const Key('day-offline')));
        parent.dayFailure = null;
        final calls = parent.dayCalls;
        await tapOn(
          tester,
          find.descendant(
            of: find.byKey(const Key('day-offline')),
            matching: find.text('Try again'),
          ),
        );
        expect(parent.dayCalls, greaterThan(calls));
        expect(find.text('No lessons for Kavya today'), findsOne);
      });
    });

    testWidgets('a timetable not shared names who can change that', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          parent: fullParent()
            ..dayFailure = const ParentFailure(ParentFailureKind.forbidden),
        );
        await scrollTo(tester, find.textContaining('timetable is not shared'));
        expect(
          find.text(
            'The timetable is not shared with this login. '
            'The school office can change that.',
          ),
          findsOne,
        );
      });
    });

    testWidgets('an error names a reference and retries', (tester) async {
      final parent = fullParent()
        ..dayFailure = const ParentFailure(
          ParentFailureKind.server,
          traceId: 'req_day1',
        );
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent);
        await scrollTo(tester, find.textContaining('req_day1'));
        parent.dayFailure = null;
        await tapOn(tester, find.text('Try again').first);
        expect(find.text('No lessons for Kavya today'), findsOne);
      });
    });

    testWidgets('switching child shows that child’s day', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        final parent = fullParent()
          ..days = {
            'child-kavya': ChildDay(
              date: today,
              lessons: [period('Mathematics', 520)],
              entries: const [],
            ),
          };
        await home(tester, parent: parent);
        await tester.tap(find.byKey(const ValueKey('child-chip-child-arjun')));
        await tester.pumpAndSettle();
        await scrollTo(tester, find.byKey(const Key('insight-day')));
        expect(find.text('No lessons for Arjun today'), findsOne);
      });
    });
  });

  group('each card in its own states', () {
    testWidgets('loading: skeletons where the cards will be', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: fullParent()..hang = true);
        expect(find.byKey(const Key('fees-loading')), findsOne);
        expect(find.byKey(const Key('results-loading')), findsOne);
        // Attendance is on the phone: it does not wait for the network.
        expect(find.byKey(const Key('insight-attendance')), findsOne);
      });
    });

    testWidgets('an error names a reference and retries', (tester) async {
      final parent = fullParent()
        ..feesFailure = const ParentFailure(
          ParentFailureKind.server,
          traceId: 'req_8f3a',
        );
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, parent: parent);
        expect(find.byKey(const ValueKey('state-error')), findsOne);
        expect(find.textContaining('req_8f3a'), findsOne);
        parent.feesFailure = null;
        await tapOn(tester, find.text('Try again').first);
        expect(find.text('₹4,200 to pay for Kavya'), findsOne);
      });
    });

    testWidgets('fees not shared with this login say who can change it', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          parent: fullParent()
            ..feesFailure = const ParentFailure(ParentFailureKind.forbidden),
        );
        expect(find.byKey(const ValueKey('state-noPermission')), findsOne);
        expect(
          find.text(
            'Fees are not shared with this login. '
            'The school office can change that.',
          ),
          findsOne,
        );
      });
    });

    testWidgets('a refresh that fails offline keeps the figures, and says '
        'when they were saved', (tester) async {
      final parent = fullParent();
      await withClock(Clock.fixed(thursday), () async {
        final container = await home(tester, parent: parent);
        parent.feesFailure = const ParentFailure(ParentFailureKind.offline);
        await container.read(feesProvider.notifier).refresh();
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('offline-banner')), findsOne);
        expect(
          find.text('Offline · showing what was saved at 9:00 AM'),
          findsOne,
        );
        expect(find.text('₹4,200 to pay for Kavya'), findsOne);
      });
    });

    testWidgets('an unknown unread count is not drawn as zero', (tester) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          parent: fullParent()
            ..unreadFailure = const ParentFailure(ParentFailureKind.offline),
        );
        await scrollTo(tester, find.byKey(const Key('open-notices')));
        expect(find.byKey(const Key('insight-messages')), findsNothing);
      });
    });

    testWidgets('attendance not shared, and not yet on the phone offline', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(tester, feed: const FeedCondition(denied: true));
        expect(
          find.text(
            'Attendance is not shared with this login. '
            'The school office can change that.',
          ),
          findsOne,
        );
      });
    });

    testWidgets('attendance offline before the first sync says so', (
      tester,
    ) async {
      await withClock(Clock.fixed(thursday), () async {
        await home(
          tester,
          register: false,
          feed: const FeedCondition(offline: true),
        );
        expect(find.byKey(const ValueKey('state-offline')), findsOne);
      });
    });
  });

  testWidgets('homework: a greyed row until there is a source, then a card', (
    tester,
  ) async {
    await withClock(Clock.fixed(thursday), () async {
      await home(tester);
      await scrollTo(tester, find.byKey(const Key('homework-coming')));
      expect(find.text('Arrives with the learning update'), findsOne);
      expect(find.byKey(const Key('insight-homework')), findsNothing);
    });
  });

  testWidgets('a homework source (S3-MOB-17) brings its card', (tester) async {
    phoneSized(tester);
    await withClock(Clock.fixed(thursday), () async {
      await pumpApp(
        tester,
        Flavor.parent,
        store: signedIn(),
        family: FakeFamilyGateway([kavya]),
        parent: fullParent(),
        attendance: kavyaRegister(),
        homework: _Homework(),
      );
      await scrollTo(tester, find.byKey(const Key('insight-homework')));
      expect(find.text('Kavya has 2 pieces of homework due'), findsOne);
      expect(
        find.text('1 past its date · Next: Fractions worksheet, Oct 24'),
        findsOne,
      );
      expect(find.byKey(const Key('homework-coming')), findsNothing);
    });
  });

  testWidgets('the cards open their detail', (tester) async {
    await withClock(Clock.fixed(thursday), () async {
      await home(tester);
      await tester.tap(find.text('See attendance'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('attendance-month')), findsOne);
      await tester.pageBack();
      await tester.pumpAndSettle();
      await tapOn(tester, find.text('See fees'));
      expect(find.byKey(const Key('fees-summary')), findsOne);
    });
  });
}

class _Homework implements HomeworkSource {
  @override
  Future<HomeworkDue?> due(String studentId) async => HomeworkDue(
    due: 2,
    overdue: 1,
    nextTitle: 'Fractions worksheet',
    nextDueOn: DateTime(2026, 10, 24),
  );
}
