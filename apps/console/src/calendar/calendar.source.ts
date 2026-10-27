import type { ApiClient, components } from '@ai-school/api-client';

/**
 * The school calendar, from `/v1/calendar` (S3-API-34).
 *
 * `error` is read for the API's own sentence on a 400 or 403, which the
 * contract does not enumerate in full.
 */
export type SchoolCalendar = components['schemas']['SchoolCalendar'];
export type CalendarEntry = components['schemas']['CalendarEntry'];
export type CalendarKind = CalendarEntry['kind'];

export interface CalendarDraft {
  branchId: string;
  kind: CalendarKind;
  title: string;
  note?: string;
  startsOn: string;
  endsOn?: string;
}

export interface CalendarPatch {
  kind?: CalendarKind;
  title?: string;
  note?: string | null;
  startsOn?: string;
  endsOn?: string;
}

export interface CalendarSource {
  read(): Promise<SchoolCalendar>;
  create(draft: CalendarDraft): Promise<CalendarEntry>;
  update(entryId: string, patch: CalendarPatch): Promise<CalendarEntry>;
  remove(entryId: string): Promise<void>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 400 a date the API refuses, with its sentence in `said`. */
export class CalendarError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The calendar API returned ${status}`);
    this.name = 'CalendarError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new CalendarError(0);
  }
}

export function apiCalendarSource(client: ApiClient): CalendarSource {
  return {
    async read() {
      const { data, response } = await reach(() => client.GET('/v1/calendar'));
      if (!response.ok || !data) throw new CalendarError(response.status);
      return data;
    },
    async create(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/calendar', { body: draft }));
      if (!response.ok || !data) throw new CalendarError(response.status, said(error));
      return data;
    },
    async update(entryId, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/calendar/{entryId}', { params: { path: { entryId } }, body: patch }),
      );
      if (!response.ok || !data) throw new CalendarError(response.status, said(error));
      return data;
    },
    async remove(entryId) {
      const { error, response } = await reach(() =>
        client.DELETE('/v1/calendar/{entryId}', { params: { path: { entryId } } }),
      );
      if (!response.ok) throw new CalendarError(response.status, said(error));
    },
  };
}
