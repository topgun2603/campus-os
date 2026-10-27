import type { ChatChannel, ChatChannelDetail, ChatMessage } from './lms.source.js';

/**
 * What a doubt is, read out of the chat API rather than kept beside it.
 *
 * S3-API-04 has no doubt table, deliberately: a doubt is a pupil asking a
 * question in a class channel, and an answer is a reply to it. Only a class
 * channel counts (owner answer D29, S3-WEB-12), as on mobile: a message in a
 * study group is a conversation, not a doubt, and is neither queued nor counted. So a doubt here is a top-level message whose author holds a pupil's seat
 * in that channel, and its answers are the messages that reply to it. It is
 * answered once somebody from the school has replied - a classmate's answer
 * is welcome and is drawn, but it does not close a doubt, because the
 * product's promise is that a teacher looks.
 *
 * Escalated is the third filter, and it is the API's own state: a study group
 * pupils asked for that is still waiting for a teacher to take it on
 * (`pending_moderator`). The prototype's escalated doubt is exactly that -
 * "Requesting a moderator for the Class 10 board group".
 */
export interface Doubt {
  message: ChatMessage;
  channel: ChatChannelDetail;
  /** Replies, oldest first, including any taken back - a tombstone, not a hole. */
  answers: ChatMessage[];
  state: 'open' | 'answered';
}

export type DoubtFilter = 'open' | 'answered' | 'escalated';
export const DOUBT_FILTERS: readonly DoubtFilter[] = ['open', 'answered', 'escalated'];

/** A conversation as the doubts screen holds it: its roster and its messages, oldest first. */
export interface Thread {
  channel: ChatChannelDetail;
  messages: ChatMessage[];
  withheld: string[];
}

/** Who each author is to the school in this channel, from the roster - ended seats included. */
export function partiesOf(channel: Pick<ChatChannelDetail, 'members'>): Map<string, string> {
  return new Map(channel.members.map((m) => [m.userId, m.partyKind]));
}

export function doubtsIn(thread: Thread): Doubt[] {
  if (thread.channel.kind !== 'section') return [];
  const party = partiesOf(thread.channel);
  const replies = new Map<string, ChatMessage[]>();
  for (const m of thread.messages) {
    if (!m.replyToMessageId) continue;
    replies.set(m.replyToMessageId, [...(replies.get(m.replyToMessageId) ?? []), m]);
  }
  return thread.messages
    .filter((m) => !m.replyToMessageId && !m.withdrawn && party.get(m.authorUserId) === 'student')
    .map((message) => {
      const answers = replies.get(message.id) ?? [];
      const answered = answers.some((a) => !a.withdrawn && party.get(a.authorUserId) === 'staff');
      return { message, channel: thread.channel, answers, state: answered ? 'answered' : 'open' };
    });
}

/** Every doubt across these threads, newest question first. */
export function allDoubts(threads: readonly Thread[]): Doubt[] {
  return threads
    .flatMap(doubtsIn)
    .sort((a, b) => (a.message.receivedAt < b.message.receivedAt ? 1 : a.message.receivedAt > b.message.receivedAt ? -1 : 0));
}

/** The counts on the three filters. */
export function countsOf(doubts: readonly Doubt[], requests: readonly ChatChannel[] | null) {
  return {
    open: doubts.filter((d) => d.state === 'open').length,
    answered: doubts.filter((d) => d.state === 'answered').length,
    escalated: requests?.length ?? 0,
  };
}

/** The name of the member of staff accountable for the channel, from its roster. */
export function moderatorOf(channel: Pick<ChatChannelDetail, 'members' | 'moderatorUserId'>): string | null {
  const seat = channel.members.find((m) => m.userId === channel.moderatorUserId);
  return seat?.label ?? null;
}

/** "12 m", "3 h", "2 d": how long ago, short, for a list. */
export function ago(iso: string, now: Date = new Date()): string {
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (minutes < 60) return `${minutes} m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h`;
  return `${Math.round(hours / 24)} d`;
}
