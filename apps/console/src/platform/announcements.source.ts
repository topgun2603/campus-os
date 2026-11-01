import type { ApiClient, components } from '@ai-school/api-client';

/** The platform's announcements (S4-PLT-17). */
export type Announcement = components['schemas']['Announcement'];
export type LiveAnnouncement = components['schemas']['LiveAnnouncement'];
export type CreateAnnouncement = components['schemas']['CreateAnnouncement'];

export interface AnnouncementsSource {
  live(): Promise<LiveAnnouncement[]>;
  list(): Promise<Announcement[]>;
  create(body: CreateAnnouncement): Promise<Announcement>;
  withdraw(id: string): Promise<Announcement>;
}

export class AnnouncementsError extends Error {
  constructor(readonly status: number) {
    super(`The announcements API returned ${status}`);
    this.name = 'AnnouncementsError';
  }
}

async function call<T>(run: () => Promise<{ data?: T; response: Response }>): Promise<T> {
  let result;
  try {
    result = await run();
  } catch {
    throw new AnnouncementsError(0);
  }
  if (!result.response.ok || !result.data) throw new AnnouncementsError(result.response.status);
  return result.data;
}

export function apiAnnouncementsSource(client: ApiClient): AnnouncementsSource {
  return {
    live: () => call(() => client.GET('/v1/me/announcements')),
    list: () => call(() => client.GET('/v1/platform/announcements')),
    create: (body) => call(() => client.POST('/v1/platform/announcements', { body })),
    withdraw: (id) => call(() => client.POST('/v1/platform/announcements/{id}/withdraw', { params: { path: { id } } })),
  };
}

/*
 * Where the shell's banner reads from. Set once by the routes, which hold the
 * API client; left unset - a test rendering the shell alone - the banner
 * draws nothing rather than reaching for a server that is not there.
 */
let bannerSource: Pick<AnnouncementsSource, 'live'> | null = null;
export const setBannerSource = (source: Pick<AnnouncementsSource, 'live'> | null): void => {
  bannerSource = source;
};
export const getBannerSource = (): Pick<AnnouncementsSource, 'live'> | null => bannerSource;
