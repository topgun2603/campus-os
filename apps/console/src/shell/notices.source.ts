import type { ApiClient, components } from '@campus-os/api-client';

/**
 * A person's in-app notices (S4-WEB-70): the header bell's list. Read from
 * `GET /v1/me/notices`, marked read with `POST /v1/me/notices/read`.
 */
export type MyNotice = components['schemas']['MyNotice'];

export interface NoticeSource {
  /** Newest first, at most 100. */
  list(): Promise<MyNotice[]>;
  /** The given ids, or every unread notice when none are given. Answers with the list as it now stands. */
  read(ids?: string[]): Promise<MyNotice[]>;
  /**
   * Calls back whenever the server says a notice arrived, until the returned function is
   * called (S4-WEB-74). Absent, the bell only polls.
   */
  subscribe?(onNotice: () => void): () => void;
}

export function apiNoticeSource(
  client: ApiClient,
  subscribe?: (onNotice: () => void) => () => void,
): NoticeSource {
  return {
    ...(subscribe ? { subscribe } : {}),
    async list() {
      const result = await client.GET('/v1/me/notices');
      if (!result.response.ok || !result.data) throw new Error(`notices ${result.response.status}`);
      return result.data;
    },
    async read(ids) {
      const result = await client.POST('/v1/me/notices/read', { body: ids ? { ids } : {} });
      if (!result.response.ok || !result.data) throw new Error(`notices ${result.response.status}`);
      return result.data;
    },
  };
}
