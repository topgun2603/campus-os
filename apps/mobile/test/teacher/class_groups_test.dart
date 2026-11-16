import 'package:campus_os_mobile/src/chat/chat_classes.dart';
import 'package:campus_os_mobile/src/chat/chat_failure.dart';
import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile/src/chat/chat_models.dart';
import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
import 'package:campus_os_mobile_core/ui/kit.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import '../chat_fakes.dart';
import '../student_fakes.dart';
import '../support.dart';
import 'teacher_support.dart';

/// Classroom cards (S4-MOB-35): a hero card per section with the two class
/// groups a tap away, the strip at the top of Messages, and a group's thread.
void main() {
  const a = MyClass(
    sectionId: 'sec-a',
    sectionName: '8-A',
    className: 'Grade 8',
    subjects: ['Science'],
    isClassTeacher: true,
    pupilCount: 4,
    guardianCount: 6,
    parents: ClassGroup(channelId: 'g-a-p', unreadCount: 3),
  );
  const b = MyClass(
    sectionId: 'sec-b',
    sectionName: '8-B',
    className: 'Grade 8',
    subjects: ['Science', 'Maths'],
    pupilCount: 2,
    guardianCount: 3,
    pupils: ClassGroup(channelId: 'g-b-s', unreadCount: 7),
  );

  Future<FakeChatGateway> pumpClass(
    WidgetTester tester, {
    List<MyClass> classes = const [a, b],
    ChatFailure? failure,
    ChatFailure? groupFailure,
    Map<String, String>? modules,
    List<ChatChannel> channels = const [],
  }) async {
    phoneSized(tester);
    final gateway = FakeChatGateway(channelList: channels)
      ..classes = classes
      ..classesFailure = failure
      ..groupFailure = groupFailure;
    await pumpTeacher(
      tester,
      seed: school,
      chat: gateway,
      overrides: [
        if (modules != null)
          accessGatewayProvider.overrideWithValue(FakeAccessGateway(modules)),
      ],
    );
    await tester.tap(find.byKey(const Key('nav-class')));
    await tester.pumpAndSettle();
    return gateway;
  }

  Finder inCard(String section, Finder f) => find.descendant(
    of: find.byKey(Key('class-section-$section')),
    matching: f,
  );

  List<String> opened(FakeChatGateway g) => [
    for (final c in g.calls)
      if (c.startsWith('group:')) c,
  ];

  testWidgets('a hero card per section: name, subjects, count, unread', (
    tester,
  ) async {
    await pumpClass(tester);
    expect(inCard('sec-a', find.text('8-A')), findsOneWidget);
    expect(inCard('sec-b', find.text('8-B')), findsOneWidget);
    expect(inCard('sec-a', find.textContaining('Science')), findsOneWidget);
    expect(
      inCard('sec-b', find.textContaining('Science, Maths')),
      findsOneWidget,
    );
    expect(inCard('sec-a', find.text('4 children')), findsOneWidget);
    expect(inCard('sec-a', find.text('Class teacher')), findsOneWidget);
    expect(
      find.descendant(
        of: find.byKey(const Key('message-parents-sec-a')),
        matching: find.text('3'),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: find.byKey(const Key('message-pupils-sec-b')),
        matching: find.text('7'),
      ),
      findsOneWidget,
    );
    expect(inCard('sec-a', find.text('Register not taken')), findsOneWidget);
    // The card body still opens the roster.
    await tester.tap(find.text('8-A').first);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('roster-asha')), findsOneWidget);
  });

  testWidgets('the Class tab has its title in a top bar, with the menu', (
    tester,
  ) async {
    await pumpClass(tester);
    final bar = find.byKey(const Key('page-bar'));
    expect(bar, findsOneWidget);
    expect(find.descendant(of: bar, matching: find.text('Class')), findsOne);
    expect(
      find.descendant(of: bar, matching: find.byKey(const Key('drawer-menu'))),
      findsOneWidget,
    );
    // The bar opens the side panel.
    await tester.tap(find.byKey(const Key('drawer-menu')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('school-drawer')), findsOneWidget);
  });

  testWidgets('Messages from the Class tab: one title, and search, archived '
      'and new chat in the bar', (tester) async {
    await pumpClass(tester);
    await tester.tap(find.byKey(const Key('messages-entry')));
    await tester.pumpAndSettle();
    final bar = find.byKey(const Key('page-bar'));
    expect(bar, findsOneWidget);
    // One bar and one title: no empty bar over a second header.
    expect(find.byType(AppBar), findsOneWidget);
    expect(find.text('Messages'), findsOneWidget);
    expect(find.descendant(of: bar, matching: find.text('Messages')), findsOne);
    for (final k in ['messages-search', 'messages-archived', 'messages-new']) {
      expect(
        find.descendant(of: bar, matching: find.byKey(Key(k))),
        findsOneWidget,
        reason: k,
      );
      expect(
        tester.getSize(find.byKey(Key(k))).shortestSide,
        greaterThanOrEqualTo(48),
        reason: k,
      );
    }
    // Pushed: it goes back, and has no menu of its own.
    expect(
      find.descendant(of: bar, matching: find.byKey(const Key('drawer-menu'))),
      findsNothing,
    );
    await tester.tap(find.byIcon(Icons.arrow_back_rounded));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('messages-entry')), findsOneWidget);
  });

  testWidgets('three sections, three colours; Messages is a chalkboard', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(
      tester,
      seed: (db) async {
        await school(db);
        await put(
          db,
          sections: [section('sec-c', 'C', room: '15')],
          students: [student('gita', 'Gita Nair', sectionId: 'sec-c')],
        );
      },
      chat: FakeChatGateway()..classes = const [a, b],
    );
    await tester.tap(find.byKey(const Key('nav-class')));
    await tester.pumpAndSettle();
    ClassHeroCard card(String id) =>
        tester.widget<ClassHeroCard>(inCard(id, find.byType(ClassHeroCard)));
    for (final id in ['sec-a', 'sec-b', 'sec-c']) {
      await tester.ensureVisible(find.byKey(Key('class-section-$id')));
    }
    final hues = {
      for (final id in ['sec-a', 'sec-b', 'sec-c']) card(id).hue,
    };
    expect(hues.length, 3);
    expect(
      find.descendant(
        of: find.byKey(const Key('messages-entry')),
        matching: find.byType(ClassHeroCard),
      ),
      findsNothing,
    );
    expect(find.byType(ChalkboardCard), findsOneWidget);
  });

  testWidgets('a card: the doodle of its first subject, and a Pupils button '
      'in the Pupils group\'s colour', (tester) async {
    await pumpClass(tester);
    final card = tester.widget<ClassHeroCard>(
      inCard('sec-a', find.byType(ClassHeroCard)),
    );
    expect(card.doodle, ClassDoodle.flask);
    final parents = tester.widget<ClassGroupButton>(
      inCard('sec-a', find.byType(ClassGroupButton)).first,
    );
    final pupils = tester.widget<ClassGroupButton>(
      inCard('sec-a', find.byType(ClassGroupButton)).last,
    );
    expect(parents.accent, card.hue);
    expect(pupils.accent, card.hue.companion);
    expect(pupils.accent, isNot(parents.accent));
  });

  testWidgets('the line under the bar follows the hour and the registers', (
    tester,
  ) async {
    await pumpClass(tester);
    expect(
      find.text('Good morning - 2 registers still to take'),
      findsOneWidget,
    );
  });

  testWidgets('every register taken: a gold star, whatever the hour', (
    tester,
  ) async {
    phoneSized(tester);
    await pumpTeacher(
      tester,
      hour: 15,
      seed: (db) => school(
        db,
        marks: [
          for (final s in ['asha', 'bilal', 'chitra', 'dev', 'esha', 'farhan'])
            mark(s, today, 'present'),
        ],
      ),
    );
    await tester.tap(find.byKey(const Key('nav-class')));
    await tester.pumpAndSettle();
    expect(find.text('All registers taken. Gold star!'), findsOneWidget);
  });

  testWidgets('one register left in the afternoon', (tester) async {
    phoneSized(tester);
    await pumpTeacher(
      tester,
      hour: 15,
      seed: (db) => school(
        db,
        marks: [
          for (final s in ['asha', 'bilal', 'chitra', 'dev'])
            mark(s, today, 'present'),
        ],
      ),
    );
    await tester.tap(find.byKey(const Key('nav-class')));
    await tester.pumpAndSettle();
    expect(
      find.text('Good afternoon - 1 register still to take'),
      findsOneWidget,
    );
  });

  testWidgets('Message parents opens the group and its thread', (tester) async {
    final gateway = await pumpClass(tester, classes: const [b]);
    await press(tester, 'message-parents-sec-b');
    await tester.pumpAndSettle();
    expect(opened(gateway), ['group:sec-b:parents']);
    expect(find.byKey(const Key('class-group-header')), findsOneWidget);
  });

  testWidgets('offline: the cards stay, the buttons are off, with a hint', (
    tester,
  ) async {
    final gateway = await pumpClass(
      tester,
      failure: const ChatFailure(ChatFailureKind.offline),
    );
    expect(find.byKey(const Key('class-section-sec-a')), findsOneWidget);
    expect(find.textContaining('need a signal'), findsOneWidget);
    await press(tester, 'message-parents-sec-a');
    await tester.pumpAndSettle();
    expect(opened(gateway), isEmpty);
    // Back online, Try again loads them and the buttons work.
    gateway.classesFailure = null;
    await tester.tap(find.byKey(const Key('class-groups-retry')));
    await tester.pumpAndSettle();
    expect(find.textContaining('need a signal'), findsNothing);
    await press(tester, 'message-pupils-sec-a');
    await tester.pumpAndSettle();
    expect(opened(gateway), ['group:sec-a:pupils']);
  });

  testWidgets('a server error says so and offers Try again', (tester) async {
    await pumpClass(tester, failure: const ChatFailure(ChatFailureKind.server));
    expect(
      find.textContaining('Could not load your class groups'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('class-groups-retry')), findsOneWidget);
  });

  testWidgets('403 hides the buttons and the notice', (tester) async {
    await pumpClass(
      tester,
      failure: const ChatFailure(ChatFailureKind.forbidden),
    );
    expect(find.byKey(const Key('class-section-sec-a')), findsOneWidget);
    expect(find.byKey(const Key('message-parents-sec-a')), findsNothing);
    expect(find.byKey(const Key('class-groups-retry')), findsNothing);
  });

  testWidgets('chat not held for writing hides the buttons', (tester) async {
    await pumpClass(tester, modules: const {'chat': 'R', 'attendance': 'W'});
    expect(find.byKey(const Key('class-section-sec-a')), findsOneWidget);
    expect(find.byKey(const Key('message-parents-sec-a')), findsNothing);
  });

  testWidgets('a refused open says so and stays on the card', (tester) async {
    await pumpClass(
      tester,
      classes: const [b],
      groupFailure: const ChatFailure(ChatFailureKind.forbidden),
    );
    await press(tester, 'message-parents-sec-b');
    await tester.pumpAndSettle();
    expect(
      find.textContaining('Could not open that class group'),
      findsOneWidget,
    );
    expect(find.byKey(const Key('class-group-header')), findsNothing);
  });

  testWidgets('the strip lists every group; an unopened one opens on tap', (
    tester,
  ) async {
    final gateway = await pumpClass(tester);
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/messages');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('class-groups-strip')), findsOneWidget);
    for (final k in [
      'sec-a:parents',
      'sec-a:pupils',
      'sec-b:parents',
      'sec-b:pupils',
    ]) {
      expect(find.byKey(Key('group-bubble-$k')), findsOneWidget, reason: k);
    }
    expect(find.text('8-A · Parents'), findsOneWidget);
    // A class's two bubbles differ, and no bubble matches another class's.
    ClassBubble bubble(String k) => tester.widget<ClassBubble>(
      find.descendant(
        of: find.byKey(Key('group-bubble-$k')),
        matching: find.byType(ClassBubble),
      ),
    );
    expect(bubble('sec-a:pupils').hue, isNot(bubble('sec-a:parents').hue));
    expect(bubble('sec-a:pupils').hue, bubble('sec-a:parents').hue.companion);
    expect(
      {
        for (final k in [
          'sec-a:parents',
          'sec-a:pupils',
          'sec-b:parents',
          'sec-b:pupils',
        ])
          bubble(k).hue,
      }.length,
      4,
    );
    // A group nobody has started has a bell to ring; an open one has not.
    expect(bubble('sec-a:parents').unopened, isFalse);
    expect(bubble('sec-a:pupils').unopened, isTrue);
    expect(
      find.bySemanticsLabel(RegExp('Ring the bell - start this group')),
      findsNWidgets(2),
    );
    await tester.tap(find.byKey(const Key('group-bubble-sec-a:pupils')));
    await tester.pumpAndSettle();
    expect(opened(gateway), ['group:sec-a:pupils']);
    // The thread wears the Pupils colour of its bubble.
    final header = tester.widget<ClassHeaderTitle>(
      find.byType(ClassHeaderTitle),
    );
    expect(header.hue, ClassHue.assign(['sec-a', 'sec-b'])['sec-a']!.companion);
    expect(find.byKey(const Key('class-group-header')), findsOneWidget);
  });

  testWidgets('a parent sees their class groups in the strip', (tester) async {
    final gateway = FakeChatGateway(
      channelList: [
        channel(
          'cg',
          kind: 'section',
          name: '8-A Parents',
          sectionId: 'sec-a',
          audience: 'parents',
          unread: 2,
        ),
        channel('d1', name: 'Ms. Bhatia'),
      ],
    );
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      chat: gateway,
      chatSocket: FakeChatSocket(),
    );
    await tester.pumpAndSettle();
    GoRouter.of(tester.element(find.byType(Scaffold).first)).push('/messages');
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('group-bubble-cg')), findsOneWidget);
    expect(find.text('8-A · Parents'), findsOneWidget);
    // The class group is in the strip only; the person is in the list.
    expect(find.byKey(const Key('chat-cg')), findsNothing);
    expect(find.byKey(const Key('chat-d1')), findsOneWidget);
  });

  testWidgets('a group thread says the section, audience and members', (
    tester,
  ) async {
    final chat = channel(
      'cg',
      kind: 'section',
      name: '8-A Pupils',
      sectionId: 'sec-a',
      audience: 'pupils',
      myRole: 'moderator',
      members: const [
        ChatMember(
          userId: meId,
          label: 'You',
          partyKind: 'staff',
          memberRole: 'moderator',
        ),
        ChatMember(
          userId: 'p1',
          label: 'Asha',
          partyKind: 'student',
          memberRole: 'member',
        ),
      ],
    );
    final gateway = FakeChatGateway(channelList: [chat], feeds: {'cg': []});
    await pumpApp(
      tester,
      Flavor.parent,
      store: MemoryKeyValueStore({StoreKeys.session: storedSession()}),
      chat: gateway,
      chatSocket: FakeChatSocket(),
    );
    await tester.pumpAndSettle();
    GoRouter.of(
      tester.element(find.byType(Scaffold).first),
    ).push('/messages/cg');
    await tester.pumpAndSettle();
    final header = find.byKey(const Key('class-group-header'));
    expect(header, findsOneWidget);
    expect(
      find.descendant(of: header, matching: find.text('8-A')),
      findsOneWidget,
    );
    expect(
      find.descendant(of: header, matching: find.text('8-A Pupils')),
      findsOneWidget,
    );
    expect(
      find.descendant(of: header, matching: find.text('Pupils · 2 members')),
      findsOneWidget,
    );
    // A parent's phone has no list of sections: the hashed hue, and for a
    // Pupils group its companion.
    expect(
      tester.widget<ClassHeaderTitle>(find.byType(ClassHeaderTitle)).hue,
      ClassHue.of('sec-a').companion,
    );
    // Nothing said yet: the group's own quiet line.
    expect(find.text('First bench is waiting. Say hello!'), findsOneWidget);
  });

  test('a bubble monogram drops the class word, the label keeps it', () {
    expect(classMonogram('Grade 10-A'), '10-A');
    expect(classMonogram('Class 9-B'), '9-B');
    expect(classMonogram('9-B'), '9-B');
    expect(classMarkOf('Grade 9-B Parents'), '9-B');
  });
}

/// Scrolls a card's button into view, above the nav bar, and taps it.
Future<void> press(WidgetTester tester, String key) async {
  await tester.ensureVisible(find.byKey(Key(key)));
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(Key(key)));
  await tester.pumpAndSettle();
}
