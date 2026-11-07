import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:socket_io_client/socket_io_client.dart' as io;

import 'package:campus_os_mobile_core/api.dart';
import 'chat_models.dart';

/// What the chat socket tells the handset (README section 9). It only
/// tells: a message is never written over it. Every payload is safe to apply
/// twice.
sealed class ChatEvent {
  const ChatEvent();
}

/// Connected and signed in. The catch-up starts after this.
class ChatReady extends ChatEvent {
  const ChatReady(this.userId, this.channels);
  final String userId;
  final List<String> channels;
}

class ChatMessageEvent extends ChatEvent {
  const ChatMessageEvent(this.message);
  final ChatMessage message;
}

class ChatWithdrawnEvent extends ChatEvent {
  const ChatWithdrawnEvent(this.channelId, this.messageId, this.reason);
  final String channelId;
  final String messageId;
  final String? reason;
}

/// A reaction, an edit or a pin: the whole state, with a version.
class ChatUpdatedEvent extends ChatEvent {
  const ChatUpdatedEvent(this.channelId, this.messageId, this.payload);
  final String channelId;
  final String messageId;
  final Map<String, dynamic> payload;
}

class ChatTypingEvent extends ChatEvent {
  const ChatTypingEvent(this.channelId, this.userId, this.label, this.start);
  final String channelId;
  final String userId;
  final String label;
  final bool start;
}

class ChatReceiptEvent extends ChatEvent {
  const ChatReceiptEvent(this.channelId, this.states);
  final String channelId;

  /// By message id.
  final Map<String, ReceiptState> states;
}

/// A seat of mine began or ended.
class ChatSeatEvent extends ChatEvent {
  const ChatSeatEvent(this.channelId, this.seated);
  final String channelId;
  final bool seated;
}

/// The token ran out (or was refused): refresh, reconnect, catch up.
class ChatNeedsToken extends ChatEvent {
  const ChatNeedsToken();
}

/// The connection dropped, or could not be made for want of a network; the
/// transport reconnects on its own and says [ChatReady] again.
class ChatLinkLost extends ChatEvent {
  const ChatLinkLost();
}

/// 'forbidden': chat is not on this account. Stop trying.
class ChatRefused extends ChatEvent {
  const ChatRefused();
}

abstract interface class ChatSocket {
  Stream<ChatEvent> get events;

  /// Connects with [token]; replaces any earlier connection.
  void connect(String token);
  void disconnect();

  /// `start` at most every 2 s while typing, `stop` when the field clears.
  void typing(String channelId, {required bool start});
}

final chatSocketProvider = Provider<ChatSocket>((ref) {
  final socket = SocketIoChatSocket(ref.watch(apiBaseUrlProvider));
  ref.onDispose(socket.dispose);
  return socket;
});

class SocketIoChatSocket implements ChatSocket {
  SocketIoChatSocket(this.url);

  final String url;
  final _events = StreamController<ChatEvent>.broadcast();
  io.Socket? _socket;

  @override
  Stream<ChatEvent> get events => _events.stream;

  @override
  void connect(String token) {
    disconnect();
    final socket = io.io(
      url,
      io.OptionBuilder()
          .setPath('/v1/chat/socket')
          .setTransports(['websocket'])
          .setAuth({'token': token})
          .disableAutoConnect()
          .enableReconnection()
          .build(),
    );
    _socket = socket;
    socket
      ..on('ready', (d) {
        final m = _map(d);
        if (m == null) return;
        _add(
          ChatReady(m['userId'] as String, [
            for (final c in (m['channels'] as List?) ?? const []) '$c',
          ]),
        );
      })
      ..on('message', (d) {
        final m = _map(d);
        if (m != null) _add(ChatMessageEvent(ChatMessage.fromJson(m)));
      })
      ..on('message.withdrawn', (d) {
        final m = _map(d);
        if (m == null) return;
        _add(
          ChatWithdrawnEvent(
            m['channelId'] as String,
            m['messageId'] as String,
            m['withdrawnReason'] as String?,
          ),
        );
      })
      ..on('message.updated', (d) {
        final m = _map(d);
        if (m == null) return;
        _add(
          ChatUpdatedEvent(
            m['channelId'] as String,
            m['messageId'] as String,
            m,
          ),
        );
      })
      ..on('typing', (d) {
        final m = _map(d);
        if (m == null) return;
        _add(
          ChatTypingEvent(
            m['channelId'] as String,
            m['userId'] as String,
            (m['label'] as String?) ?? '',
            m['state'] == 'start',
          ),
        );
      })
      ..on('receipt', (d) {
        final m = _map(d);
        if (m == null) return;
        final states = <String, ReceiptState>{};
        for (final r in (m['messages'] as List?) ?? const []) {
          final e = (r as Map).cast<String, dynamic>();
          final s = switch (e['state']) {
            'read' => ReceiptState.read,
            'delivered' => ReceiptState.delivered,
            _ => ReceiptState.sent,
          };
          states[e['messageId'] as String] = s;
        }
        _add(ChatReceiptEvent(m['channelId'] as String, states));
      })
      ..on('seat', (d) {
        final m = _map(d);
        if (m == null) return;
        _add(ChatSeatEvent(m['channelId'] as String, m['state'] == 'seated'));
      })
      ..on('session.expired', (_) => _add(const ChatNeedsToken()))
      ..on('connect_error', (d) {
        final code = _map(d)?['data'] is Map
            ? ((_map(d)!['data'] as Map)['code'])
            : null;
        // Only the server's own refusals name a code. Anything else is the
        // network (no route, a timeout): the transport keeps retrying by
        // itself, and spending a token refresh on it would only burn the
        // refresh budget while there is no signal.
        _add(switch (code) {
          'forbidden' => const ChatRefused(),
          'unauthorized' => const ChatNeedsToken(),
          _ => const ChatLinkLost(),
        });
      })
      ..onDisconnect((_) => _add(const ChatLinkLost()))
      ..connect();
  }

  Map<String, dynamic>? _map(Object? d) {
    final v = d is List && d.isNotEmpty ? d.first : d;
    return v is Map ? v.cast<String, dynamic>() : null;
  }

  void _add(ChatEvent e) {
    if (!_events.isClosed) _events.add(e);
  }

  @override
  void disconnect() {
    _socket
      ?..dispose()
      ..close();
    _socket = null;
  }

  @override
  void typing(String channelId, {required bool start}) {
    _socket?.emit('typing', {
      'channelId': channelId,
      'state': start ? 'start' : 'stop',
    });
  }

  void dispose() {
    disconnect();
    _events.close();
  }
}
