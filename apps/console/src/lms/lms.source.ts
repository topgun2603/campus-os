import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where Smart LMS comes from: the content library (S3-API-03) and the
 * classroom channels (S3-API-04).
 *
 * One source for both halves of the screen, because the handoff draws them as
 * one screen - "open content network + closed classroom space" - and the API
 * gates both on the same cell, `smart_lms`. The doubts screen reads the chat
 * half of this too, so it lives here rather than in a second copy.
 */
export type ContentItem = components['schemas']['ContentSummary'];
export type ContentPage = components['schemas']['ContentPage'];
export type ChatChannel = components['schemas']['ChatChannelSummary'];
export type ChatChannelDetail = components['schemas']['ChatChannelDetail'];
export type ChatMember = components['schemas']['ChatMemberSummary'];
export type ChatMessage = components['schemas']['ChatMessageRecord'];
export type ChatFeed = components['schemas']['ChatFeed'];
export type ChatSendResult = components['schemas']['ChatSendResult'];

export type Visibility = ContentItem['visibility'];

export interface LibraryQuery {
  /** A tab: who the item is shared with. Absent is "All". */
  visibility?: Visibility | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** A send, as the composer hands it over. The key is minted once and kept across retries. */
export interface OutgoingMessage {
  body: string;
  idempotencyKey: string;
  clientTs: string;
  replyToMessageId?: string | undefined;
}

export interface LmsSource {
  library(query: LibraryQuery): Promise<ContentPage>;
  /** The conversations this person has a current seat in. */
  channels(): Promise<ChatChannel[]>;
  channel(id: string): Promise<ChatChannelDetail>;
  /** Newest first, as the API pages it. */
  feed(channelId: string, before?: string): Promise<ChatFeed>;
  send(channelId: string, message: OutgoingMessage): Promise<ChatSendResult>;
  withdraw(messageId: string, reason: string): Promise<ChatMessage>;
  markRead(channelId: string, messageId: string): Promise<void>;
  /** Groups somebody asked for that no member of staff has taken on. Needs W. */
  awaitingModerator(): Promise<ChatChannel[]>;
  /** A member of staff takes a conversation on, and is seated in it in the same act. */
  nameModerator(channelId: string, userId: string): Promise<ChatChannelDetail>;
  /** Finish a group without ending its record. */
  archive(channelId: string): Promise<ChatChannelDetail>;
  /** A teacher-created study group: it opens with its moderator already named. */
  createGroup(group: NewStudyGroup): Promise<ChatChannelDetail>;
}

export interface NewStudyGroup {
  branchId: string;
  name: string;
  topic?: string | undefined;
  moderatorUserId: string;
}

export function apiLmsSource(client: ApiClient): LmsSource {
  return {
    async library({ visibility, q, page, pageSize }) {
      const { data, response } = await reach(() =>
        client.GET('/v1/learning/content', {
          params: {
            query: {
              ...(visibility ? { visibility } : {}),
              ...(q ? { q } : {}),
              ...(page ? { page } : {}),
              ...(pageSize ? { pageSize } : {}),
            },
          },
        }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async channels() {
      const { data, response } = await reach(() => client.GET('/v1/chat/channels'));
      if (!response.ok || !data) throw new LmsError(response.status);
      return data.items;
    },

    async channel(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/chat/channels/{id}', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async feed(channelId, before) {
      const { data, response } = await reach(() =>
        client.GET('/v1/chat/channels/{id}/messages', {
          params: { path: { id: channelId }, query: { ...(before ? { before } : {}), limit: 100 } },
        }),
      );
      if (!response.ok || !data) throw new LmsError(response.status);
      return data;
    },

    async send(channelId, message) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/chat/channels/{id}/messages', {
          params: { path: { id: channelId } },
          body: {
            body: message.body,
            idempotencyKey: message.idempotencyKey,
            clientTs: message.clientTs,
            ...(message.replyToMessageId ? { replyToMessageId: message.replyToMessageId } : {}),
          },
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async withdraw(messageId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/chat/messages/{id}/withdraw', {
          params: { path: { id: messageId } },
          body: { reason },
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async markRead(channelId, messageId) {
      const { response } = await reach(() =>
        client.POST('/v1/chat/channels/{id}/read', {
          params: { path: { id: channelId } },
          body: { messageId },
        }),
      );
      if (!response.ok) throw new LmsError(response.status);
    },

    async awaitingModerator() {
      const { data, response } = await reach(() => client.GET('/v1/chat/channels/awaiting-moderator'));
      if (!response.ok || !data) throw new LmsError(response.status);
      return data.items;
    },

    async nameModerator(channelId, userId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/chat/channels/{id}/moderator', {
          params: { path: { id: channelId } },
          body: { userId },
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async archive(channelId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/chat/channels/{id}/archive', { params: { path: { id: channelId } } }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },

    async createGroup({ branchId, name, topic, moderatorUserId }) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/chat/channels', {
          body: { kind: 'group', branchId, name, moderatorUserId, ...(topic ? { topic } : {}) },
        }),
      );
      if (!response.ok || !data) throw new LmsWriteError(response.status, said(error));
      return data;
    },
  };
}

/**
 * A request that never reached the server is status 0, not an exception of
 * another type.
 *
 * openapi-fetch lets fetch's own TypeError through when there is no network,
 * and a screen that has to tell "offline" from "refused" needs one shape for
 * both. Zero is what every other source in the console reports for it.
 */
export async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new LmsError(0);
  }
}

/** The server's own sentence, or '' when it said nothing a person can act on. */
export function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

/**
 * The status, carried through. 0 is "never reached the server", 403 is a role
 * without smart_lms, 404 is a conversation this person may not see.
 */
export class LmsError extends Error {
  constructor(readonly status: number) {
    super(`The LMS API returned ${status}`);
    this.name = 'LmsError';
  }
}

/** A write that was refused, with what the server said about it. */
export class LmsWriteError extends LmsError {
  readonly said: string;

  constructor(status: number, said: string) {
    super(status);
    this.name = 'LmsWriteError';
    this.said = said;
    if (said) this.message = said;
  }
}
