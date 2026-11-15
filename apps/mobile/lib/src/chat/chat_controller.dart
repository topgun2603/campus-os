import 'dart:async';
import 'dart:convert';

import 'package:clock/clock.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'package:campus_os_mobile_core/auth/auth_controller.dart';
import 'package:campus_os_mobile_core/sync/local_database.dart';
import 'package:campus_os_mobile_core/sync/local_first.dart';
import 'package:campus_os_mobile_core/sync/sync_providers.dart';
import 'chat_failure.dart';
import 'chat_gateway.dart';
import 'chat_models.dart';
import 'chat_socket.dart';

/// How a list or a thread stands, so a screen can draw one of its five states.
enum ChatLoad {
  loading,
  ready,

  /// No network and nothing saved to show.
  offline,

  /// Chat is not on this account, or this conversation is not theirs.
  noPermission,
  error,
}

@immutable
class ChatThread {
  const ChatThread({
    this.messages = const [],
    this.nextBefore,
    this.load = ChatLoad.loading,
    this.loadingOlder = false,
    this.complete = false,
    this.pins = const [],
  });

  /// Newest first, as the feed gives them.
  final List<ChatMessage> messages;
  final String? nextBefore;
  final ChatLoad load;
  final bool loadingOlder;

  /// A full page has been fetched, not only the one-message preview.
  final bool complete;
  final List<ChatMessage> pins;

  ChatThread copyWith({
    List<ChatMessage>? messages,
    String? nextBefore,
    bool clearBefore = false,
    ChatLoad? load,
    bool? loadingOlder,
    bool? complete,
    List<ChatMessage>? pins,
  }) => ChatThread(
    messages: messages ?? this.messages,
    nextBefore: clearBefore ? null : (nextBefore ?? this.nextBefore),
    load: load ?? this.load,
    loadingOlder: loadingOlder ?? this.loadingOlder,
    complete: complete ?? this.complete,
    pins: pins ?? this.pins,
  );

  ChatMessage? messageById(String id) {
    for (final m in messages) {
      if (m.id == id) return m;
    }
    return null;
  }
}

@immutable
class ChatState {
  const ChatState({
    this.channels = const {},
    this.load = ChatLoad.loading,
    this.threads = const {},
    this.typing = const {},
    this.me,
    this.connected = false,
    this.openChannel,
  });

  final Map<String, ChatChannel> channels;
  final ChatLoad load;
  final Map<String, ChatThread> threads;

  /// By conversation, then by person: the names typing now.
  final Map<String, Map<String, String>> typing;

  /// My user id, from the socket's `ready` or the access token.
  final String? me;
  final bool connected;

  /// The conversation on screen, whose arrivals are read at once.
  final String? openChannel;

  ChatThread threadOf(String id) => threads[id] ?? const ChatThread();

  /// My list: pinned first, then newest message first.
  List<ChatChannel> get list {
    final all = channels.values
        .where((c) => !c.archived && !c.seatEnded)
        .toList();
    all.sort((a, b) {
      if (a.pinned != b.pinned) return a.pinned ? -1 : 1;
      final at = _last(a);
      final bt = _last(b);
      return bt.compareTo(at);
    });
    return all;
  }

  DateTime _last(ChatChannel c) =>
      threads[c.id]?.messages.firstOrNull?.receivedAt ??
      c.lastMessageAt ??
      DateTime.fromMillisecondsSinceEpoch(0);

  int get unreadTotal => channels.values
      .where((c) => !c.muted && !c.archived)
      .fold(0, (n, c) => n + c.unreadCount);

  ChatState copyWith({
    Map<String, ChatChannel>? channels,
    ChatLoad? load,
    Map<String, ChatThread>? threads,
    Map<String, Map<String, String>>? typing,
    String? me,
    bool? connected,
    String? openChannel,
    bool clearOpen = false,
  }) => ChatState(
    channels: channels ?? this.channels,
    load: load ?? this.load,
    threads: threads ?? this.threads,
    typing: typing ?? this.typing,
    me: me ?? this.me,
    connected: connected ?? this.connected,
    openChannel: clearOpen ? null : (openChannel ?? this.openChannel),
  );
}

/// The signed-in person's chats: the list, the threads they have opened, the
/// socket's live events and the REST catch-up after every reconnect
/// (README section 2). Kept for as long as the same person is signed in.
///
/// Sends do not pass through here; they go through the outbox, and a thread
/// draws the unsent ones over these messages.
final chatControllerProvider = NotifierProvider<ChatController, ChatState>(
  ChatController.new,
);

/// Whether anybody is signed in, and as whom (a tenant), so the controller is
/// rebuilt from nothing when the person changes.
final _chatIdentityProvider = Provider<String?>((ref) {
  final session = ref.watch(authControllerProvider).value;
  return session?.tenantSlug;
});

class ChatController extends Notifier<ChatState> {
  late ChatGateway _gateway;
  late ChatSocket _socket;
  StreamSubscription<ChatEvent>? _events;
  String? _cursor;
  bool _stopped = false;
  int _tokenAttempts = 0;
  final _typingTimers = <String, Timer>{};
  DateTime? _typingSentAt;
  bool _catchingUp = false;

  /// The server said chat is not on this account: stop reconnecting.
  bool _refused = false;

  /// The phone's own copy of the chat feeds (S3-MOB-27), and what has been
  /// taken from it: so a conversation shows with no signal, a withdrawn
  /// message loses its words as the feed delivers it, and a message or
  /// conversation the feed has dropped (pruned, or out of reach) leaves the
  /// screen once the feed has the whole picture again.
  LocalDatabase? _db;
  StreamSubscription<_MirrorRead>? _mirror;
  final _mirroredChannels = <String>{};
  final _mirroredMessages = <String, ({String channelId, String record})>{};

  @override
  ChatState build() {
    ref.watch(_chatIdentityProvider);
    _gateway = ref.watch(chatGatewayProvider);
    _socket = ref.watch(chatSocketProvider);
    _stopped = false;
    _db = ref.watch(localDatabaseProvider);
    _mirroredChannels.clear();
    _mirroredMessages.clear();
    _events = _socket.events.listen(_onEvent);
    // After build: the first read looks at the state build returns.
    Future<void>(_watchMirror);
    ref.onDispose(() {
      _stopped = true;
      _events?.cancel();
      _mirror?.cancel();
      _socket.disconnect();
      for (final t in _typingTimers.values) {
        t.cancel();
      }
    });
    Future<void>(start);
    return ChatState(me: _subject(_token()));
  }

  String? _token() =>
      ref.read(authControllerProvider.notifier).current?.accessToken;

  /// The `sub` of the access token: who I am before the socket says so.
  static String? _subject(String? jwt) {
    if (jwt == null) return null;
    try {
      final part = jwt.split('.')[1];
      final json = utf8.decode(base64Url.decode(base64Url.normalize(part)));
      return (jsonDecode(json) as Map)['sub'] as String?;
    } on Object {
      return null;
    }
  }

  /// First sign-in order (README section 2): the cursor, then the list, then
  /// the socket.
  Future<void> start() async {
    if (_stopped) return;
    try {
      _cursor ??= (await _gateway.changes()).cursor;
    } on Object {
      // Offline: the socket's ready takes the cursor later.
    }
    await refreshChannels();
    _connect();
  }

  void _connect() {
    final token = _token();
    if (token == null || _stopped || _refused) return;
    _socket.connect(token);
  }

  /// Loads my list and one preview line for each conversation.
  Future<void> refreshChannels() async {
    try {
      final list = await _gateway.channels();
      if (_stopped) return;
      state = state.copyWith(
        channels: {for (final c in list) c.id: c},
        load: ChatLoad.ready,
      );
      await Future.wait([for (final c in list) _preview(c.id)]);
    } on Object catch (error) {
      if (_stopped) return;
      final f = ChatFailure.of(error);
      state = state.copyWith(
        load: state.channels.isNotEmpty
            ? ChatLoad.ready
            : switch (f.kind) {
                ChatFailureKind.offline => ChatLoad.offline,
                ChatFailureKind.forbidden => ChatLoad.noPermission,
                _ => ChatLoad.error,
              },
      );
    }
  }

  Future<void> _preview(String id) async {
    if (state.threads[id]?.complete ?? false) return;
    try {
      final page = await _gateway.feed(id, limit: 1);
      if (_stopped) return;
      _putMessages(id, page.messages, preview: true);
    } on Object {
      // A preview is a nicety; the list stands without it.
    }
  }

  // ----------------------------------------------------------- the mirror

  void _watchMirror() {
    final db = _db;
    if (db == null || _stopped) return;
    _mirror = db
        .watchAny<_MirrorRead>([
          db.chatChannels,
          db.chatMessages,
          db.syncStates,
        ], () => _readMirror(db, {...state.threads.keys, ?state.openChannel}))
        .listen(_foldMirror, onError: (Object _) {});
  }

  Future<_MirrorRead> _readMirror(LocalDatabase db, Set<String> open) async {
    final channels = await db.select(db.chatChannels).get();
    final latest = {
      for (final r
          in await db
              .customSelect(
                'SELECT channel_id, MAX(received_at) AS at FROM chat_messages '
                'GROUP BY channel_id',
                readsFrom: {db.chatMessages},
              )
              .get())
        r.read<String>('channel_id'): DateTime.tryParse(r.read<String>('at')),
    };
    final messages = <String, List<LocalChatMessage>>{
      for (final id in open)
        id: await (db.select(
          db.chatMessages,
        )..where((m) => m.channelId.equals(id))).get(),
    };
    final feed = await feedConditionOf(db, const [
      chatChannelsFeed,
      chatMessagesFeed,
    ], offline: false);
    return _MirrorRead(channels, latest, messages, feed);
  }

  /// Reads the mirror now (for a conversation just opened) and folds it in.
  Future<void> _applyMirror({String? extra}) async {
    final db = _db;
    if (db == null || _stopped) return;
    try {
      final read = await _readMirror(db, {
        ...state.threads.keys,
        ?state.openChannel,
        ?extra,
      });
      if (!_stopped) _foldMirror(read);
    } on Object {
      // The phone's copy is a nicety; the network path stands without it.
    }
  }

  void _foldMirror(_MirrorRead read) {
    if (_stopped) return;
    final settled = read.feed.settled;

    // Conversations.
    final channels = {...state.channels};
    final seen = <String>{};
    for (final row in read.channels) {
      seen.add(row.id);
      final held = channels[row.id];
      final last = read.latest[row.id];
      channels[row.id] = ChatChannel(
        id: row.id,
        kind: row.kind,
        name: row.name,
        topic: row.topic,
        status: row.status,
        myRole: row.left ? null : (row.memberRole ?? 'member'),
        // What is only the server's to say, or only this phone's, is kept.
        unreadCount: held?.unreadCount ?? 0,
        lastMessageAt: [held?.lastMessageAt, last].nonNulls.fold<DateTime?>(
          null,
          (a, b) => a == null || b.isAfter(a) ? b : a,
        ),
        muted: held?.muted ?? false,
        pinned: held?.pinned ?? false,
        archived: (held?.archived ?? false) || row.archivedAt != null,
        moderatorUserId: row.moderatorUserId,
        members: held?.members ?? const [],
      );
    }
    if (settled) {
      for (final gone in _mirroredChannels.difference(seen)) {
        channels.remove(gone);
      }
    }
    _mirroredChannels
      ..clear()
      ..addAll(seen);

    // Messages of the conversations in hand.
    final threads = {...state.threads};
    for (final entry in read.messages.entries) {
      final thread = threads[entry.key] ?? const ChatThread();
      final byId = {for (final m in thread.messages) m.id: m};
      final present = <String>{};
      for (final row in entry.value) {
        present.add(row.id);
        final applied = _mirroredMessages[row.id];
        if (applied != null &&
            applied.record == row.record &&
            byId.containsKey(row.id)) {
          continue;
        }
        try {
          byId[row.id] = ChatMessage.fromJson(
            jsonDecode(row.record) as Map<String, dynamic>,
          );
          _mirroredMessages[row.id] = (
            channelId: entry.key,
            record: row.record,
          );
        } on Object {
          // A record this build cannot read: not drawn, not dropped either.
        }
      }
      if (settled) {
        final dropped = [
          for (final e in _mirroredMessages.entries)
            if (e.value.channelId == entry.key && !present.contains(e.key))
              e.key,
        ];
        for (final id in dropped) {
          byId.remove(id);
          _mirroredMessages.remove(id);
        }
      }
      final list = byId.values.toList();
      _sort(list);
      threads[entry.key] = thread.copyWith(
        messages: list,
        load: thread.messages.isEmpty && list.isNotEmpty
            ? ChatLoad.ready
            : null,
      );
    }

    var load = state.load;
    if (channels.isNotEmpty &&
        (load == ChatLoad.loading ||
            load == ChatLoad.offline ||
            load == ChatLoad.error)) {
      load = ChatLoad.ready;
    }
    state = state.copyWith(channels: channels, threads: threads, load: load);
  }

  // ------------------------------------------------------------- the socket

  void _onEvent(ChatEvent e) {
    switch (e) {
      case ChatReady(:final userId):
        _tokenAttempts = 0;
        state = state.copyWith(me: userId, connected: true);
        unawaited(catchUp());
      case ChatLinkLost():
        state = state.copyWith(connected: false);
      case ChatNeedsToken():
        state = state.copyWith(connected: false);
        unawaited(_renewToken());
      case ChatRefused():
        _refused = true;
        _socket.disconnect();
        state = state.copyWith(connected: false, load: ChatLoad.noPermission);
      case ChatMessageEvent(:final message):
        _arrived(message);
      case ChatWithdrawnEvent(
        :final channelId,
        :final messageId,
        :final reason,
      ):
        _edit(
          channelId,
          messageId,
          (m) => m.copyWith(
            withdrawn: true,
            withdrawnReason: reason,
            clearBody: true,
            attachments: const [],
            pinned: false,
          ),
        );
      case ChatUpdatedEvent(:final channelId, :final messageId, :final payload):
        _edit(channelId, messageId, (m) => m.applyUpdate(payload));
      case ChatTypingEvent():
        _typingEvent(e);
      case ChatReceiptEvent(:final channelId, :final states):
        for (final entry in states.entries) {
          _edit(channelId, entry.key, (m) => m.copyWith(receipt: entry.value));
        }
      case ChatSeatEvent(:final channelId, :final seated):
        if (seated) {
          unawaited(refreshChannels());
          unawaited(catchUp());
        } else {
          // The thread stays openable by id and reads what came before; the
          // list drops it (README section 9, `seat`).
          _channel(channelId, (c) => c.copyWith(clearRole: true));
        }
    }
  }

  Future<void> _renewToken() async {
    if (_stopped || _tokenAttempts >= 3) return;
    _tokenAttempts++;
    try {
      final session = await ref.read(authControllerProvider.notifier).refresh();
      if (session == null || _stopped) return;
      _socket.connect(session.accessToken);
    } on Object {
      // Offline or signed out: the next foreground starts again.
    }
  }

  /// README section 2, step 3: everything since the cursor, applied by id,
  /// repeated while there is more.
  ///
  /// With no cursor to start from - the first start had no signal, or the
  /// server refused the one held - there is nothing to catch up *from*: take
  /// a fresh cursor first, then reload the list and the thread on screen
  /// whole, so nothing between the last thing seen and the new cursor is
  /// lost. A list that never loaded is reloaded too.
  Future<void> catchUp() async {
    if (_catchingUp || _stopped) return;
    _catchingUp = true;
    var applied = 0;
    var resync = state.load != ChatLoad.ready;
    try {
      for (var attempt = 0; attempt < 2 && !_stopped; attempt++) {
        if (_cursor == null) {
          _cursor = (await _gateway.changes()).cursor;
          resync = true;
          break;
        }
        try {
          var more = true;
          while (more && !_stopped) {
            final page = await _gateway.changes(since: _cursor);
            _cursor = page.cursor;
            for (final m in page.messages) {
              _replace(m);
              applied++;
            }
            more = page.more;
          }
          break;
        } on ChatFailure catch (f) {
          // 400 is a cursor this endpoint did not issue: start again without
          // it (README section 3, `/changes`).
          if (f.kind != ChatFailureKind.invalid) rethrow;
          _cursor = null;
        }
      }
    } on Object {
      // Offline again: the next ready or foreground tries once more.
    } finally {
      _catchingUp = false;
    }
    if (_stopped) return;
    if (resync || applied > 0) await refreshChannels();
    final open = state.openChannel;
    if (resync && open != null) await refreshThread(open);
  }

  /// The app came back to the foreground (README section 2, step 4): a link
  /// that dropped while in a pocket is made again, with a fresh token if it
  /// needs one; a live one catches up.
  Future<void> resumed() async {
    if (_stopped) return;
    _tokenAttempts = 0;
    if (state.connected) return catchUp();
    _connect();
  }

  // --------------------------------------------------------------- messages

  /// A message the socket delivered: store it, count it, acknowledge it.
  void _arrived(ChatMessage m) {
    final known = state.threads[m.channelId]?.messageById(m.id) != null;
    _replace(m);
    final mine = m.ownedBy(state.me);
    final channel = state.channels[m.channelId];
    if (channel == null) {
      unawaited(refreshChannels());
      return;
    }
    if (mine || known) return;
    if (state.openChannel == m.channelId) {
      unawaited(markRead(m.channelId));
    } else {
      _channel(m.channelId, (c) => c.copyWith(unreadCount: c.unreadCount + 1));
      unawaited(
        _gateway.delivered(m.channelId, m.id).then((_) {}, onError: (_) {}),
      );
    }
  }

  /// The record replaces whatever is held under its id.
  void _replace(ChatMessage m) {
    final thread = state.threads[m.channelId] ?? const ChatThread();
    final list = [...thread.messages];
    final at = list.indexWhere((x) => x.id == m.id);
    if (at >= 0) {
      list[at] = m;
    } else {
      list.add(m);
    }
    _sort(list);
    state = state.copyWith(
      threads: {
        ...state.threads,
        m.channelId: thread.copyWith(
          messages: list,
          load: thread.messages.isEmpty ? ChatLoad.ready : null,
        ),
      },
    );
  }

  void _putMessages(
    String channelId,
    List<ChatMessage> fresh, {
    bool preview = false,
  }) {
    final thread = state.threads[channelId] ?? const ChatThread();
    final byId = {for (final m in thread.messages) m.id: m};
    for (final m in fresh) {
      byId[m.id] = m;
    }
    final list = byId.values.toList();
    _sort(list);
    state = state.copyWith(
      threads: {
        ...state.threads,
        channelId: thread.copyWith(
          messages: list,
          load: ChatLoad.ready,
          complete: preview ? thread.complete : true,
        ),
      },
    );
  }

  static void _sort(List<ChatMessage> list) => list.sort((a, b) {
    final c = b.receivedAt.compareTo(a.receivedAt);
    return c != 0 ? c : b.id.compareTo(a.id);
  });

  void _edit(
    String channelId,
    String messageId,
    ChatMessage Function(ChatMessage) change,
  ) {
    final thread = state.threads[channelId];
    if (thread == null) return;
    final at = thread.messages.indexWhere((m) => m.id == messageId);
    if (at < 0) return;
    final list = [...thread.messages];
    list[at] = change(list[at]);
    state = state.copyWith(
      threads: {
        ...state.threads,
        channelId: thread.copyWith(messages: list),
      },
    );
  }

  void _channel(String id, ChatChannel Function(ChatChannel) change) {
    final c = state.channels[id];
    if (c == null) return;
    state = state.copyWith(channels: {...state.channels, id: change(c)});
  }

  // ----------------------------------------------------------------- thread

  /// Opens a conversation: the first page, the pinned bar, and everything on
  /// screen read. What the phone holds shows while the page loads.
  Future<void> openThread(String channelId) async {
    state = state.copyWith(openChannel: channelId);
    // What the phone holds shows at once, signal or not.
    await _applyMirror(extra: channelId);
    final held = state.threadOf(channelId);
    if (!held.complete) {
      state = state.copyWith(
        threads: {
          ...state.threads,
          channelId: held.copyWith(
            load: held.messages.isEmpty ? ChatLoad.loading : ChatLoad.ready,
          ),
        },
      );
    }
    try {
      final channel = await _gateway.channel(channelId);
      if (!_stopped) {
        state = state.copyWith(
          channels: {
            ...state.channels,
            channelId: channel.copyWith(
              unreadCount: state.channels[channelId]?.unreadCount,
            ),
          },
        );
      }
      final page = await _gateway.feed(channelId);
      if (_stopped) return;
      _putMessages(channelId, page.messages);
      final thread = state.threadOf(channelId);
      state = state.copyWith(
        threads: {
          ...state.threads,
          channelId: thread.copyWith(
            nextBefore: page.nextBefore,
            clearBefore: page.nextBefore == null,
          ),
        },
      );
      unawaited(_loadPins(channelId));
      await markRead(channelId);
    } on Object catch (error) {
      if (_stopped) return;
      final f = ChatFailure.of(error);
      final thread = state.threadOf(channelId);
      state = state.copyWith(
        threads: {
          ...state.threads,
          channelId: thread.copyWith(
            load: thread.messages.isNotEmpty
                ? ChatLoad.ready
                : switch (f.kind) {
                    ChatFailureKind.offline => ChatLoad.offline,
                    ChatFailureKind.forbidden ||
                    ChatFailureKind.notFound => ChatLoad.noPermission,
                    _ => ChatLoad.error,
                  },
          ),
        },
      );
    }
  }

  /// A fresh first page, merged in: after the outbox lands a send while the
  /// socket is not there to say so.
  Future<void> refreshThread(String channelId) async {
    try {
      final page = await _gateway.feed(channelId);
      if (!_stopped) _putMessages(channelId, page.messages);
    } on Object {
      // The socket or the next catch-up brings it.
    }
  }

  void closeThread(String channelId) {
    if (state.openChannel == channelId) {
      state = state.copyWith(clearOpen: true);
    }
    stopTyping(channelId);
  }

  Future<void> _loadPins(String channelId) async {
    try {
      final pins = await _gateway.pins(channelId);
      if (_stopped) return;
      final thread = state.threadOf(channelId);
      state = state.copyWith(
        threads: {
          ...state.threads,
          channelId: thread.copyWith(pins: pins),
        },
      );
    } on Object {
      // The bar is a nicety.
    }
  }

  Future<void> loadOlder(String channelId) async {
    final thread = state.threadOf(channelId);
    final before = thread.nextBefore;
    if (before == null || thread.loadingOlder) return;
    state = state.copyWith(
      threads: {
        ...state.threads,
        channelId: thread.copyWith(loadingOlder: true),
      },
    );
    try {
      final page = await _gateway.feed(channelId, before: before);
      if (_stopped) return;
      _putMessages(channelId, page.messages);
      state = state.copyWith(
        threads: {
          ...state.threads,
          channelId: state
              .threadOf(channelId)
              .copyWith(
                nextBefore: page.nextBefore,
                clearBefore: page.nextBefore == null,
                loadingOlder: false,
              ),
        },
      );
    } on Object {
      if (_stopped) return;
      state = state.copyWith(
        threads: {
          ...state.threads,
          channelId: state.threadOf(channelId).copyWith(loadingOlder: false),
        },
      );
    }
  }

  /// The thread is on screen: the newest message from somebody else is read.
  Future<void> markRead(String channelId) async {
    final newest = state
        .threadOf(channelId)
        .messages
        .where((m) => !m.ownedBy(state.me))
        .firstOrNull;
    _channel(channelId, (c) => c.copyWith(unreadCount: 0));
    if (newest == null) return;
    try {
      await _gateway.read(channelId, newest.id);
    } on Object {
      // Forward-only and harmless to repeat: the next open sends it again.
    }
  }

  // ---------------------------------------------------------------- the acts

  /// Reacts (or takes the reaction back when it is the same one). Optimistic;
  /// restored and rethrown if the server refuses.
  Future<void> react(ChatMessage m, String name) async {
    final before = m;
    final same = m.myReaction == name;
    final counts = {...m.reactions};
    if (m.myReaction != null) {
      final n = (counts[m.myReaction] ?? 1) - 1;
      if (n <= 0) {
        counts.remove(m.myReaction);
      } else {
        counts[m.myReaction!] = n;
      }
    }
    if (!same) counts[name] = (counts[name] ?? 0) + 1;
    _edit(
      m.channelId,
      m.id,
      (x) => x.copyWith(
        reactions: counts,
        myReaction: same ? null : name,
        clearMyReaction: same,
      ),
    );
    try {
      if (same) {
        await _gateway.unreact(m.id);
      } else {
        await _gateway.react(m.id, name);
      }
    } on Object {
      _edit(m.channelId, m.id, (_) => before);
      rethrow;
    }
  }

  Future<void> edit(ChatMessage m, String body) async {
    final updated = await _gateway.edit(m.id, body);
    _edit(m.channelId, m.id, (_) => updated);
  }

  Future<void> withdraw(ChatMessage m, String reason) async {
    try {
      await _gateway.withdraw(m.id, reason);
    } on ChatFailure catch (f) {
      // Already withdrawn is done.
      if (f.kind != ChatFailureKind.conflict) rethrow;
    }
    _edit(
      m.channelId,
      m.id,
      (x) => x.copyWith(
        withdrawn: true,
        withdrawnReason: reason,
        clearBody: true,
        attachments: const [],
        pinned: false,
      ),
    );
  }

  Future<void> report(ChatMessage m, String reason) =>
      _gateway.report(m.id, reason);

  Future<void> pin(ChatMessage m, {required bool pinned}) async {
    await _gateway.pin(m.id, pinned: pinned);
    _edit(m.channelId, m.id, (x) => x.copyWith(pinned: pinned));
    unawaited(_loadPins(m.channelId));
  }

  /// My own list: mute `8h`, `1w`, `always`, `off`; pin; archive.
  Future<void> preferences(
    String channelId, {
    String? mute,
    bool? pinned,
    bool? archived,
  }) async {
    await _gateway.preferences(
      channelId,
      mute: mute,
      pinned: pinned,
      archived: archived,
    );
    _channel(
      channelId,
      (c) => c.copyWith(
        muted: mute == null ? null : mute != 'off',
        pinned: pinned,
        archived: archived,
      ),
    );
  }

  /// Opens (or returns) my line with a contact, and holds it in the list.
  Future<ChatChannel> openDirect(ChatContact c, ContactReason reason) async {
    final channel = await _gateway.openDirect(
      contactUserId: c.userId,
      studentId: reason.studentId,
      // Exactly the reason that was tapped. Without it, somebody who both
      // teaches and guards the child is a 400 asking which.
      relation: reason.relation,
    );
    state = state.copyWith(channels: {...state.channels, channel.id: channel});
    return channel;
  }

  /// Opens one of a section's two class groups (S4-MOB-35): the thread can
  /// then be pushed, because the channel is in the state it reads.
  Future<ChatChannel> openSectionGroup(
    String sectionId,
    String audience,
  ) async {
    final channel = await _gateway.openSectionGroup(sectionId, audience);
    state = state.copyWith(channels: {...state.channels, channel.id: channel});
    return channel;
  }

  // ----------------------------------------------------------------- typing

  /// The composer changed. `start` at most every two seconds while there is
  /// text; `stop` when it clears.
  void typingChanged(String channelId, String text) {
    final channel = state.channels[channelId];
    if (channel == null || !channel.canWrite) return;
    if (text.isEmpty) return stopTyping(channelId);
    final now = clock.now();
    if (_typingSentAt != null &&
        now.difference(_typingSentAt!) < const Duration(seconds: 2)) {
      return;
    }
    _typingSentAt = now;
    _socket.typing(channelId, start: true);
  }

  void stopTyping(String channelId) {
    if (_typingSentAt == null) return;
    _typingSentAt = null;
    _socket.typing(channelId, start: false);
  }

  void _typingEvent(ChatTypingEvent e) {
    final key = '${e.channelId}/${e.userId}';
    _typingTimers.remove(key)?.cancel();
    final channel = {...?state.typing[e.channelId]};
    if (e.start && e.userId != state.me) {
      channel[e.userId] = e.label;
      // Hide ~6 s after the last start.
      _typingTimers[key] = Timer(const Duration(seconds: 6), () {
        _typingEvent(ChatTypingEvent(e.channelId, e.userId, e.label, false));
      });
    } else {
      channel.remove(e.userId);
    }
    if (_stopped) return;
    state = state.copyWith(typing: {...state.typing, e.channelId: channel});
  }
}

/// One read of the chat mirrors.
class _MirrorRead {
  const _MirrorRead(this.channels, this.latest, this.messages, this.feed);

  final List<LocalChatChannel> channels;

  /// When each conversation's newest message arrived.
  final Map<String, DateTime?> latest;

  /// The messages of the conversations in hand, by conversation.
  final Map<String, List<LocalChatMessage>> messages;
  final FeedCondition feed;
}

/// How current the phone's copy of the chats is, for the "last updated" line.
final chatFeedProvider = Provider.autoDispose<FeedCondition>(
  (ref) => ref.watch(
    feedConditionProvider(feedKey([chatChannelsFeed, chatMessagesFeed])),
  ),
);
