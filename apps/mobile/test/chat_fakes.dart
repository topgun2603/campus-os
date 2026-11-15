import 'dart:async';
import 'dart:typed_data';

import 'package:campus_os_mobile/src/chat/chat_classes.dart';
import 'package:campus_os_mobile/src/chat/chat_failure.dart';
import 'package:campus_os_mobile/src/chat/chat_gateway.dart';
import 'package:campus_os_mobile/src/chat/chat_media.dart';
import 'package:campus_os_mobile/src/chat/chat_models.dart';
import 'package:campus_os_mobile/src/chat/chat_socket.dart';
import 'package:clock/clock.dart';

/// The signed-in person's user id in chat tests; also what the fake socket
/// says in `ready`.
const meId = 'user-me';

ChatChannel channel(
  String id, {
  String kind = 'direct',
  String? name,
  String? topic,
  String status = 'open',
  String? myRole = 'member',
  int unread = 0,
  bool pinned = false,
  bool muted = false,
  String? moderator = 'user-teacher',
  List<ChatMember> members = const [],
  DateTime? lastMessageAt,
  String? sectionId,
  String? audience,
}) => ChatChannel(
  id: id,
  kind: kind,
  name: name ?? 'Chat $id',
  topic: topic,
  status: status,
  myRole: myRole,
  unreadCount: unread,
  pinned: pinned,
  muted: muted,
  moderatorUserId: moderator,
  members: members,
  lastMessageAt: lastMessageAt,
  sectionId: sectionId,
  audience: audience,
);

ChatMessage message(
  String id,
  String channelId, {
  String author = 'user-teacher',
  String label = 'Ms. Bhatia',
  String? body = 'Hello',
  int minutesAgo = 5,
  List<ChatAttachment> attachments = const [],
  String? replyTo,
  bool withdrawn = false,
  bool edited = false,
  bool pinned = false,
  Map<String, int> reactions = const {},
  String? myReaction,
  ReceiptState? receipt,
  bool held = false,
  String? version,
}) => ChatMessage(
  id: id,
  channelId: channelId,
  authorUserId: author,
  authorLabel: label,
  receivedAt: clock.now().subtract(Duration(minutes: minutesAgo)),
  body: withdrawn ? null : body,
  attachments: attachments,
  replyToMessageId: replyTo,
  withdrawn: withdrawn,
  edited: edited,
  pinned: pinned,
  reactions: reactions,
  myReaction: myReaction,
  receipt: receipt,
  held: held,
  version: version,
);

ChatMessage mine(
  String id,
  String channelId, {
  String body = 'Thank you',
  int minutesAgo = 4,
  ReceiptState receipt = ReceiptState.sent,
}) => message(
  id,
  channelId,
  author: meId,
  label: 'You',
  body: body,
  minutesAgo: minutesAgo,
  receipt: receipt,
);

class FakeChatGateway implements ChatGateway {
  FakeChatGateway({
    this.channelList = const [],
    Map<String, List<ChatMessage>>? feeds,
    this.contactList = const [],
  }) : feeds = feeds ?? {};

  List<ChatChannel> channelList;
  Map<String, List<ChatMessage>> feeds;
  List<ChatContact> contactList;
  List<ChatMessage> pinList = const [];
  List<ChatHit> hits = const [];

  /// Thrown by [channels] while set.
  ChatFailure? channelsFailure;
  ChatFailure? actFailure;
  ChatFailure? uploadFailure;

  final calls = <String>[];
  final changesSince = <String?>[];
  final relations = <String?>[];

  /// Answers the next catch-up from a cursor with a 400 (a cursor this
  /// server did not issue), once.
  bool refuseCursorOnce = false;
  int _cursor = 0;

  void _act(String call) {
    calls.add(call);
    final f = actFailure;
    if (f != null) throw f;
  }

  @override
  Future<List<ChatChannel>> channels({bool archived = false}) async {
    final f = channelsFailure;
    if (f != null) throw f;
    return channelList.where((c) => c.archived == archived).toList();
  }

  @override
  Future<ChatChannel> channel(String id) async => channelList.firstWhere(
    (c) => c.id == id,
    orElse: () => throw const ChatFailure(ChatFailureKind.notFound),
  );

  @override
  Future<void> preferences(
    String channelId, {
    String? mute,
    bool? pinned,
    bool? archived,
  }) async => _act('preferences:$channelId:$mute:$pinned:$archived');

  @override
  Future<ChatPage> feed(
    String channelId, {
    String? before,
    int limit = 50,
  }) async {
    final all = feeds[channelId] ?? const <ChatMessage>[];
    return ChatPage(all.take(limit).toList());
  }

  @override
  Future<List<ChatMessage>> pins(String channelId) async => pinList;

  @override
  Future<ChatChanges> changes({String? since}) async {
    changesSince.add(since);
    if (since != null && refuseCursorOnce) {
      refuseCursorOnce = false;
      throw const ChatFailure(ChatFailureKind.invalid);
    }
    return ChatChanges(
      messages: const [],
      cursor: 'c${++_cursor}',
      more: false,
    );
  }

  @override
  Future<List<ChatHit>> search(String q, {String? channelId}) async {
    calls.add('search:$q');
    return hits;
  }

  @override
  Future<List<ChatContact>> contacts({String? q}) async {
    final f = channelsFailure;
    if (f != null) throw f;
    return contactList;
  }

  @override
  Future<ChatChannel> openDirect({
    required String contactUserId,
    String? studentId,
    String? relation,
  }) async {
    calls.add('direct:$contactUserId:$studentId');
    relations.add(relation);
    const opened = ChatChannel(
      id: 'opened',
      kind: 'direct',
      name: 'Opened',
      myRole: 'member',
    );
    channelList = [...channelList, opened];
    feeds['opened'] = const [];
    return opened;
  }

  /// What `my-classes` answers, and what stops it ([classesFailure]).
  List<MyClass> classes = const [];
  ChatFailure? classesFailure;

  @override
  Future<List<MyClass>> myClasses() async {
    calls.add('my-classes');
    final f = classesFailure;
    if (f != null) throw f;
    return classes;
  }

  /// Why opening a class group fails, while set.
  ChatFailure? groupFailure;

  @override
  Future<ChatChannel> openSectionGroup(
    String sectionId,
    String audience,
  ) async {
    calls.add('group:$sectionId:$audience');
    final f = groupFailure;
    if (f != null) throw f;
    final opened = ChatChannel(
      id: 'group-$sectionId-$audience',
      kind: 'section',
      name: '$sectionId ${audience == 'parents' ? 'Parents' : 'Pupils'}',
      myRole: 'moderator',
      sectionId: sectionId,
      audience: audience,
    );
    channelList = [
      for (final c in channelList)
        if (c.id != opened.id) c,
      opened,
    ];
    feeds[opened.id] = const [];
    return opened;
  }

  @override
  Future<ChatAttachment> upload(
    String channelId, {
    required String path,
    required String fileName,
    required String kind,
    int? durationMs,
  }) async {
    final f = uploadFailure;
    if (f != null) throw f;
    calls.add('upload:$kind:${durationMs ?? ''}');
    return ChatAttachment(
      id: 'upload-1',
      kind: kind,
      contentType: 'audio/mp4',
      bytes: 100,
      fileName: fileName,
      durationMs: durationMs,
    );
  }

  @override
  Future<Uint8List> attachment(String id) async => Uint8List(0);

  @override
  Future<void> react(String messageId, String emoji) async =>
      _act('react:$messageId:$emoji');

  @override
  Future<void> unreact(String messageId) async => _act('unreact:$messageId');

  @override
  Future<ChatMessage> edit(String messageId, String body) async {
    _act('edit:$messageId:$body');
    final all = feeds.values.expand((m) => m);
    final old = all.firstWhere((m) => m.id == messageId);
    return old.copyWith(body: body, edited: true);
  }

  @override
  Future<void> withdraw(String messageId, String reason) async =>
      _act('withdraw:$messageId:$reason');

  @override
  Future<void> report(String messageId, String reason) async =>
      _act('report:$messageId:$reason');

  @override
  Future<void> pin(String messageId, {required bool pinned}) async =>
      _act('pin:$messageId:$pinned');

  @override
  Future<void> delivered(String channelId, String messageId) async =>
      calls.add('delivered:$channelId:$messageId');

  @override
  Future<void> read(String channelId, String messageId) async =>
      calls.add('read:$channelId:$messageId');
}

class FakeChatSocket implements ChatSocket {
  final _events = StreamController<ChatEvent>.broadcast();
  final tokens = <String>[];
  final typed = <String>[];

  @override
  Stream<ChatEvent> get events => _events.stream;

  @override
  void connect(String token) {
    tokens.add(token);
  }

  @override
  void disconnect() {}

  @override
  void typing(String channelId, {required bool start}) =>
      typed.add('$channelId:${start ? 'start' : 'stop'}');

  void emit(ChatEvent e) => _events.add(e);

  void ready([List<String> channels = const []]) =>
      emit(ChatReady(meId, channels));
}

class FakeChatPicker implements AttachmentPicker {
  PickedFile? next;

  @override
  Future<PickedFile?> photo({required bool camera}) async => next;

  @override
  Future<PickedFile?> document() async => next;
}

class FakeRecorder implements VoiceRecorder {
  bool allowed = true;
  bool cancelled = false;
  RecordedVoice? result = const RecordedVoice(
    path: '/tmp/voice.m4a',
    durationMs: 4200,
    waveform: [0.4, 0.8, 0.5],
  );

  @override
  Stream<double> get level => const Stream.empty();

  @override
  Future<bool> start() async => allowed;

  @override
  Future<RecordedVoice?> stop() async => result;

  @override
  Future<void> cancel() async => cancelled = true;
}

class FakePlayer implements VoicePlayer {
  final played = <int>[];

  @override
  Future<void> play(
    Uint8List bytes, {
    required void Function(double progress) onProgress,
    required void Function() onDone,
  }) async => played.add(bytes.length);

  @override
  Future<void> stop() async {}
}

class FakeOpener implements FileOpener {
  final opened = <String>[];

  @override
  Future<void> open(Uint8List bytes, String fileName) async =>
      opened.add(fileName);
}
