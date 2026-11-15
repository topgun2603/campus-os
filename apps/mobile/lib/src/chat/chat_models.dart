import 'package:clock/clock.dart';
import 'package:flutter/foundation.dart';

/// What chat means on a phone (S3-MOB-16), parsed from the shapes in
/// `services/api/src/chat/README.md`. Plain values with no Flutter widgets,
/// so every rule about what to offer is testable without a screen.

/// The six reactions the server takes, by name. The handset draws the emoji.
const reactionEmoji = <String, String>{
  'thumbs_up': '\u{1F44D}',
  'heart': '❤️',
  'laugh': '\u{1F602}',
  'wow': '\u{1F62E}',
  'sad': '\u{1F622}',
  'thanks': '\u{1F64F}',
};

/// The edit window: fifteen minutes from `receivedAt`.
const editWindow = Duration(minutes: 15);

/// The server's limit on a message body.
const maxBodyLength = 4000;

/// One conversation in the list, and in a thread's header.
@immutable
class ChatChannel {
  const ChatChannel({
    required this.id,
    required this.kind,
    required this.name,
    this.topic,
    this.status = 'open',
    this.myRole,
    this.unreadCount = 0,
    this.lastMessageAt,
    this.muted = false,
    this.pinned = false,
    this.archived = false,
    this.moderatorUserId,
    this.members = const [],
    this.sectionId,
    this.audience,
  });

  factory ChatChannel.fromJson(Map<String, dynamic> j) => ChatChannel(
    id: j['id'] as String,
    kind: j['kind'] as String,
    name: j['name'] as String,
    topic: j['topic'] as String?,
    status: (j['status'] as String?) ?? 'open',
    myRole: j['myRole'] as String?,
    unreadCount: (j['unreadCount'] as num?)?.toInt() ?? 0,
    lastMessageAt: _time(j['lastMessageAt']),
    muted: j['muted'] == true,
    pinned: j['pinned'] == true,
    archived: j['archived'] == true,
    moderatorUserId: j['moderatorUserId'] as String?,
    sectionId: j['sectionId'] as String?,
    audience: j['audience'] as String?,
    members: [
      for (final m in (j['members'] as List?) ?? const [])
        ChatMember.fromJson(m as Map<String, dynamic>),
    ],
  );

  final String id;

  /// `direct`, `section`, `group` or `announcement`.
  final String kind;
  final String name;
  final String? topic;

  /// `pending_moderator`, `open` or `archived`.
  final String status;

  /// `member`, `moderator`, `observer`, or null: watching over, or the seat
  /// has ended.
  final String? myRole;
  final int unreadCount;
  final DateTime? lastMessageAt;
  final bool muted;
  final bool pinned;
  final bool archived;
  final String? moderatorUserId;
  final List<ChatMember> members;

  /// The class section this is the group of, and who it is for (`parents` or
  /// `pupils`): set on the two groups a section has (S4-API-111), null on
  /// every other conversation.
  final String? sectionId;
  final String? audience;

  /// One of a class's two groups (S4-MOB-35), drawn in the class colour.
  bool get isClassGroup => sectionId != null && audience != null;

  bool get isDirect => kind == 'direct';
  bool get isGroup => !isDirect;
  bool get isModerator => myRole == 'moderator';
  bool get isObserver => myRole == 'observer';
  bool get seatEnded => myRole == null;
  bool get open => status == 'open';

  /// Whether the composer, reactions, uploads and typing are offered. The
  /// server refuses them to an observer, a seat that has ended and a
  /// conversation that is not open; so does the screen. An announcement
  /// channel is the moderator's to post in.
  bool get canWrite =>
      open &&
      !seatEnded &&
      !isObserver &&
      (kind != 'announcement' || isModerator);

  /// Reactions are the readers' to give, even where only the moderator posts.
  bool get canReact => open && !seatEnded && !isObserver;

  /// Pins are the moderator's alone.
  bool get canPin => isModerator && open;

  bool get awaitingModerator => status == 'pending_moderator';

  ChatChannel copyWith({
    int? unreadCount,
    DateTime? lastMessageAt,
    bool? muted,
    bool? pinned,
    bool? archived,
    String? myRole,
    bool clearRole = false,
    List<ChatMember>? members,
  }) => ChatChannel(
    id: id,
    kind: kind,
    name: name,
    topic: topic,
    status: status,
    myRole: clearRole ? null : (myRole ?? this.myRole),
    unreadCount: unreadCount ?? this.unreadCount,
    lastMessageAt: lastMessageAt ?? this.lastMessageAt,
    muted: muted ?? this.muted,
    pinned: pinned ?? this.pinned,
    archived: archived ?? this.archived,
    moderatorUserId: moderatorUserId,
    members: members ?? this.members,
    sectionId: sectionId,
    audience: audience,
  );
}

@immutable
class ChatMember {
  const ChatMember({
    required this.userId,
    required this.label,
    required this.partyKind,
    required this.memberRole,
    this.left = false,
  });

  factory ChatMember.fromJson(Map<String, dynamic> j) => ChatMember(
    userId: j['userId'] as String,
    label: (j['label'] as String?) ?? '',
    partyKind: (j['partyKind'] as String?) ?? '',
    memberRole: (j['memberRole'] as String?) ?? 'member',
    left: j['leftAt'] != null,
  );

  final String userId;
  final String label;
  final String partyKind;
  final String memberRole;
  final bool left;
}

/// A file on a message: its kind decides the bubble.
@immutable
class ChatAttachment {
  const ChatAttachment({
    required this.id,
    required this.kind,
    required this.contentType,
    required this.bytes,
    required this.fileName,
    this.width,
    this.height,
    this.durationMs,
  });

  factory ChatAttachment.fromJson(Map<String, dynamic> j) => ChatAttachment(
    id: j['id'] as String,
    kind: (j['kind'] as String?) ?? 'document',
    contentType: (j['contentType'] as String?) ?? '',
    bytes: (j['bytes'] as num?)?.toInt() ?? 0,
    fileName: (j['fileName'] as String?) ?? '',
    width: (j['width'] as num?)?.toInt(),
    height: (j['height'] as num?)?.toInt(),
    durationMs: (j['durationMs'] as num?)?.toInt(),
  );

  final String id;

  /// `image`, `document` or `voice`.
  final String kind;
  final String contentType;
  final int bytes;
  final String fileName;
  final int? width;
  final int? height;
  final int? durationMs;

  bool get isImage => kind == 'image';
  bool get isVoice => kind == 'voice';

  double get aspectRatio => (width != null && height != null && height! > 0)
      ? (width! / height!).clamp(0.6, 1.8)
      : 4 / 3;
}

/// `sent` one tick, `delivered` two grey, `read` two in the read colour.
enum ReceiptState { sent, delivered, read }

/// A message as this reader is shown it. One shape for the feed, the
/// catch-up, a send's answer and the socket.
@immutable
class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.channelId,
    required this.authorUserId,
    required this.authorLabel,
    required this.receivedAt,
    this.body,
    this.attachments = const [],
    this.replyToMessageId,
    this.held = false,
    this.withdrawn = false,
    this.withdrawnReason,
    this.edited = false,
    this.pinned = false,
    this.reactions = const {},
    this.myReaction,
    this.receipt,
    this.version,
  });

  factory ChatMessage.fromJson(Map<String, dynamic> j) {
    final reactions = <String, int>{};
    for (final r in (j['reactions'] as List?) ?? const []) {
      final m = r as Map<String, dynamic>;
      reactions[m['emoji'] as String] = (m['count'] as num).toInt();
    }
    final receipt = j['receipt'] as Map<String, dynamic>?;
    return ChatMessage(
      id: j['id'] as String,
      channelId: j['channelId'] as String,
      authorUserId: j['authorUserId'] as String,
      authorLabel: (j['authorLabel'] as String?) ?? '',
      receivedAt: _time(j['receivedAt']) ?? _time(j['clientTs']) ?? clock.now(),
      body: j['body'] as String?,
      attachments: [
        for (final a in (j['attachments'] as List?) ?? const [])
          ChatAttachment.fromJson(a as Map<String, dynamic>),
      ],
      replyToMessageId: j['replyToMessageId'] as String?,
      held: j['held'] == true,
      withdrawn: j['withdrawn'] == true,
      withdrawnReason: j['withdrawnReason'] as String?,
      edited: j['edited'] == true,
      pinned: j['pinnedAt'] != null,
      reactions: reactions,
      myReaction: j['myReaction'] as String?,
      receipt: _receipt(receipt?['state'] as String?),
    );
  }

  final String id;
  final String channelId;
  final String authorUserId;
  final String authorLabel;
  final DateTime receivedAt;

  /// Absent on a withdrawn message this reader may not read.
  final String? body;
  final List<ChatAttachment> attachments;
  final String? replyToMessageId;

  /// Held for quiet hours: only its sender and the moderator see it yet.
  final bool held;
  final bool withdrawn;
  final String? withdrawnReason;
  final bool edited;
  final bool pinned;

  /// By the reaction's name (`thumbs_up`), most first.
  final Map<String, int> reactions;
  final String? myReaction;

  /// On the reader's own messages only.
  final ReceiptState? receipt;

  /// The last `message.updated` version applied, as a big integer string.
  final String? version;

  bool ownedBy(String? userId) => userId != null && userId == authorUserId;

  /// Offered only in the 15 minutes after the server received it, on a
  /// message that stands, with words to change.
  bool canEdit(String? me, {DateTime? now}) =>
      ownedBy(me) &&
      !withdrawn &&
      !held &&
      (body?.isNotEmpty ?? false) &&
      (now ?? clock.now()).difference(receivedAt) < editWindow;

  /// Pinned or not is the moderator's call; a withdrawn or held message takes
  /// no pin and no reaction.
  bool get takesReaction => !withdrawn && !held;

  ChatMessage copyWith({
    String? body,
    bool? edited,
    bool? pinned,
    Map<String, int>? reactions,
    String? myReaction,
    bool clearMyReaction = false,
    ReceiptState? receipt,
    bool? withdrawn,
    String? withdrawnReason,
    bool clearBody = false,
    String? version,
    List<ChatAttachment>? attachments,
  }) => ChatMessage(
    id: id,
    channelId: channelId,
    authorUserId: authorUserId,
    authorLabel: authorLabel,
    receivedAt: receivedAt,
    body: clearBody ? null : (body ?? this.body),
    attachments: attachments ?? this.attachments,
    replyToMessageId: replyToMessageId,
    held: held,
    withdrawn: withdrawn ?? this.withdrawn,
    withdrawnReason: withdrawnReason ?? this.withdrawnReason,
    edited: edited ?? this.edited,
    pinned: pinned ?? this.pinned,
    reactions: reactions ?? this.reactions,
    myReaction: clearMyReaction ? null : (myReaction ?? this.myReaction),
    receipt: receipt ?? this.receipt,
    version: version ?? this.version,
  );

  /// Applies a socket `message.updated` if it is newer than what is held.
  ChatMessage applyUpdate(Map<String, dynamic> u) {
    final incoming = BigInt.tryParse('${u['version']}');
    final held = BigInt.tryParse(version ?? '');
    if (incoming != null && held != null && incoming <= held) return this;
    final reactions = <String, int>{};
    for (final r in (u['reactions'] as List?) ?? const []) {
      final m = r as Map<String, dynamic>;
      reactions[m['emoji'] as String] = (m['count'] as num).toInt();
    }
    return ChatMessage(
      id: id,
      channelId: channelId,
      authorUserId: authorUserId,
      authorLabel: authorLabel,
      receivedAt: receivedAt,
      body: (u['body'] as String?) ?? body,
      attachments: attachments,
      replyToMessageId: replyToMessageId,
      held: this.held,
      withdrawn: withdrawn,
      withdrawnReason: withdrawnReason,
      edited: u['edited'] == true,
      pinned: u['pinnedAt'] != null,
      reactions: reactions,
      myReaction: u['myReaction'] as String?,
      receipt: receipt,
      version: incoming?.toString() ?? version,
    );
  }
}

/// A person the new-chat picker offers, with why.
@immutable
class ChatContact {
  const ChatContact({
    required this.userId,
    required this.label,
    required this.partyKind,
    this.designation,
    required this.reasons,
  });

  factory ChatContact.fromJson(Map<String, dynamic> j) => ChatContact(
    userId: j['userId'] as String,
    label: j['label'] as String,
    partyKind: (j['partyKind'] as String?) ?? '',
    designation: j['designation'] as String?,
    reasons: [
      for (final r in (j['reasons'] as List?) ?? const [])
        ContactReason.fromJson(r as Map<String, dynamic>),
    ],
  );

  final String userId;
  final String label;
  final String partyKind;
  final String? designation;
  final List<ContactReason> reasons;
}

@immutable
class ContactReason {
  const ContactReason({
    required this.relation,
    this.studentId,
    this.studentLabel,
    this.subjects = const [],
  });

  factory ContactReason.fromJson(Map<String, dynamic> j) => ContactReason(
    relation: j['relation'] as String,
    studentId: j['studentId'] as String?,
    studentLabel: j['studentLabel'] as String?,
    subjects: [for (final s in (j['subjects'] as List?) ?? const []) '$s'],
  );

  /// `pupil`, `guardian`, `colleague`, `class_teacher` or `teacher`.
  final String relation;
  final String? studentId;
  final String? studentLabel;
  final List<String> subjects;
}

/// A search hit: the message and the conversation it is in.
@immutable
class ChatHit {
  const ChatHit({required this.message, required this.channelName});

  final ChatMessage message;
  final String channelName;
}

/// A page of messages, newest first.
@immutable
class ChatPage {
  const ChatPage(this.messages, {this.nextBefore});

  final List<ChatMessage> messages;
  final String? nextBefore;
}

@immutable
class ChatChanges {
  const ChatChanges({
    required this.messages,
    required this.cursor,
    required this.more,
  });

  final List<ChatMessage> messages;
  final String cursor;
  final bool more;
}

/// The server's answer to a send that did not queue: kept for the screens
/// that show "will be delivered at 7 AM".
@immutable
class ChatSendResult {
  const ChatSendResult({required this.message, required this.held});

  final ChatMessage message;
  final bool held;
}

/// An upload waiting to be named by a message.
@immutable
class ChatUpload {
  const ChatUpload(this.attachment);

  final ChatAttachment attachment;
}

DateTime? _time(Object? v) =>
    v is String ? DateTime.tryParse(v)?.toLocal() : null;

ReceiptState? _receipt(String? s) => switch (s) {
  'sent' => ReceiptState.sent,
  'delivered' => ReceiptState.delivered,
  'read' => ReceiptState.read,
  _ => null,
};
