import 'package:campus_os_mobile/src/chat/chat_classes.dart';
import 'package:campus_os_mobile/src/chat/chat_failure.dart';
import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile/src/chat/chat_models.dart';
import 'package:campus_os_mobile_core/auth/my_access.dart';
import 'package:campus_os_mobile_core/flavor.dart';
import 'package:campus_os_mobile_core/store.dart';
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
    await tester.tap(find.byKey(const Key('group-bubble-sec-a:pupils')));
    await tester.pumpAndSettle();
    expect(opened(gateway), ['group:sec-a:pupils']);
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
