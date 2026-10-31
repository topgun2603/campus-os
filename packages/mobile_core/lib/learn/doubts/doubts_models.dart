/// Doubts and study groups, read out of the chat API (S3-API-04) the way the
/// console reads them (S3-WEB-05, apps/console/src/lms/doubts.ts).
///
/// There is no doubt table, deliberately: a doubt is a pupil asking a
/// question in a class channel, and an answer is a reply to it. It is answered once somebody from the school has replied - a
/// classmate's answer is welcome and is drawn, but it does not close a doubt,
/// because the promise is that a teacher looks.
library;

enum ChannelKind { direct, section, group, announcement, other }

enum ChannelStatus { pendingModerator, open, archived }

enum SeatRole { member, moderator, observer }

enum PartyKind { staff, student, guardian, other }

class LearnChannel {
  const LearnChannel({
    required this.id,
    required this.kind,
    required this.name,
    required this.branchId,
    this.topic,
    this.status = ChannelStatus.open,
    this.myRole,
    this.unread = 0,
    this.lastMessageAt,
    this.sectionId,
    this.moderatorUserId,
  });

  final String id;
  final ChannelKind kind;
  final String name;
  final String branchId;
  final String? topic;
  final ChannelStatus status;

  /// Null for a channel this person administers without a seat in it.
  final SeatRole? myRole;
  final int unread;
  final DateTime? lastMessageAt;
  final String? sectionId;
  final String? moderatorUserId;

  /// Where doubts are asked: a class's channel. The console also reads
  /// study groups for doubts (doubts.ts); on the phone a group is where
  /// pupils talk, and every "ok" and "see you Saturday" in it would read as
  /// an unanswered doubt in the teacher's queue. A group is moderated in its
  /// own screen instead.
  bool get holdsDoubts => kind == ChannelKind.section;

  /// Whether this person can post here: seated, not an observer, open.
  bool get canPost =>
      status == ChannelStatus.open &&
      myRole != null &&
      myRole != SeatRole.observer;
}

class ChannelMember {
  const ChannelMember({
    required this.userId,
    required this.party,
    required this.role,
    this.label,
    this.onBehalfOfStudentId,
    this.leftAt,
  });

  final String userId;
  final String? label;
  final PartyKind party;
  final SeatRole role;
  final String? onBehalfOfStudentId;
  final DateTime? leftAt;

  bool get current => leftAt == null;
}

class ChannelMessage {
  const ChannelMessage({
    required this.id,
    required this.channelId,
    required this.authorUserId,
    required this.authorLabel,
    required this.receivedAt,
    this.body,
    this.replyToMessageId,
    this.withdrawn = false,
    this.held = false,
    this.queued = false,
  });

  final String id;
  final String channelId;
  final String authorUserId;
  final String authorLabel;
  final String? body;
  final String? replyToMessageId;
  final DateTime receivedAt;
  final bool withdrawn;

  /// Sent in quiet hours, delivered later.
  final bool held;

  /// On this phone, not yet sent - drawn from the outbox.
  final bool queued;
}

/// One conversation: its roster and its messages, oldest first.
class ChannelThread {
  const ChannelThread({
    required this.channel,
    required this.members,
    required this.messages,
  });

  final LearnChannel channel;
  final List<ChannelMember> members;
  final List<ChannelMessage> messages;

  /// Who each author is to the school, from the roster, ended seats included.
  Map<String, PartyKind> get parties => {
    for (final m in members) m.userId: m.party,
  };

  int get currentMembers => members.where((m) => m.current).length;

  String? get moderatorName => members
      .where((m) => m.userId == channel.moderatorUserId)
      .firstOrNull
      ?.label;

  ChannelThread withQueued(List<ChannelMessage> queued) => ChannelThread(
    channel: channel,
    members: members,
    messages: [...messages, ...queued],
  );
}

class Doubt {
  const Doubt({
    required this.question,
    required this.channel,
    required this.answers,
    required this.answered,
  });

  final ChannelMessage question;
  final LearnChannel channel;

  /// Replies, oldest first, including any withdrawn - a tombstone, not a
  /// hole.
  final List<ChannelMessage> answers;

  /// A member of staff replied.
  final bool answered;
}

/// The doubts in one thread: top-level messages by a pupil's seat, with the
/// replies to each. A queued question (on this phone, not yet sent) is a
/// doubt too - the pupil sees it at once.
List<Doubt> doubtsIn(ChannelThread thread, {String? me}) {
  final party = thread.parties;
  final replies = <String, List<ChannelMessage>>{};
  for (final m in thread.messages) {
    final to = m.replyToMessageId;
    if (to == null) continue;
    (replies[to] ??= []).add(m);
  }
  return [
    for (final m in thread.messages)
      if (m.replyToMessageId == null &&
          !m.withdrawn &&
          (party[m.authorUserId] == PartyKind.student ||
              (m.queued && m.authorUserId == me)))
        Doubt(
          question: m,
          channel: thread.channel,
          answers: replies[m.id] ?? const [],
          answered: (replies[m.id] ?? const []).any(
            (a) => !a.withdrawn && party[a.authorUserId] == PartyKind.staff,
          ),
        ),
  ];
}

/// Every doubt across [threads], newest question first.
List<Doubt> allDoubts(List<ChannelThread> threads, {String? me}) =>
    [for (final t in threads) ...doubtsIn(t, me: me)]
      ..sort((a, b) => b.question.receivedAt.compareTo(a.question.receivedAt));
