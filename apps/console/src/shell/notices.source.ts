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
}

export function apiNoticeSource(client: ApiClient): NoticeSource {
  return {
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
