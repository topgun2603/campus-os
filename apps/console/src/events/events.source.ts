import type { ApiClient, components } from '@campus-os/api-client';

/**
 * School events, from `/v1/events` (S4-API-04; the screen is S4-WEB-05), beside
 * the holidays and closures of `/v1/calendar` (S3-API-34), which stay where the
 * attendance views read them.
 *
 * `error` is read for the API's own sentence on a 400, 403 or 409, which the
 * contract does not enumerate in full - "a cancelled event cannot be published"
 * is the API's to say.
 */
export type SchoolEvent = components['schemas']['SchoolEvent'];
export type EventStatus = SchoolEvent['status'];
export type CalendarEntry = components['schemas']['CalendarEntry'];
export type CalendarKind = CalendarEntry['kind'];

/** A section a class can be narrowed to. */
export interface AudienceSection {
  id: string;
  name: string;
}

/** A class at a campus, with its sections: what the audience picker offers. */
export interface AudienceClass {
  id: string;
  branchId: string;
  name: string;
  sections: AudienceSection[];
}

export interface Campus {
  id: string;
  name: string;
}

export interface EventsSnapshot {
  from: string;
  to: string;
  events: SchoolEvent[];
  /**
   * Everything on the school calendar in the window: holidays, closures, exam
   * days, and any legacy calendar "event" from before Events existed, shown so
   * it can be removed (S4-WEB-90). None of them is published to anyone.
   */
  holidays: CalendarEntry[];
  /** False when /v1/events refused this person: the calendar is shown, the events are not. */
  eventsAllowed: boolean;
  campuses: Campus[];
  classes: AudienceClass[];
}

export interface EventDraft {
  branchId: string;
  title: string;
  description?: string;
  location?: string;
  startsOn: string;
  endsOn?: string;
  startsAt?: string;
  endsAt?: string;
  audience?: { classId?: string; sectionId?: string };
}

export interface EventPatch {
  title?: string;
  description?: string | null;
  location?: string | null;
  startsOn?: string;
  endsOn?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  audience?: { classId?: string; sectionId?: string };
}

/** What the calendar form offers. A legacy "event" entry can be changed or removed, never made. */
export type HolidayKind = 'holiday' | 'non_working' | 'exam';

export interface HolidayDraft {
  branchId: string;
  kind: HolidayKind;
  title: string;
  startsOn: string;
  endsOn?: string;
}

export interface HolidayPatch {
  kind?: HolidayKind;
  title?: string;
  startsOn?: string;
  endsOn?: string;
}

export interface EventsSource {
  /** Everything the screen shows for one window of days. */
  read(window: { from: string; to: string }): Promise<EventsSnapshot>;
  create(draft: EventDraft): Promise<SchoolEvent>;
  update(eventId: string, patch: EventPatch): Promise<SchoolEvent>;
  publish(eventId: string): Promise<SchoolEvent>;
  cancel(eventId: string, reason: string): Promise<SchoolEvent>;
  /** A holiday or closure goes on the school calendar, where attendance already reads it. */
  addHoliday(draft: HolidayDraft): Promise<CalendarEntry>;
  updateHoliday(entryId: string, patch: HolidayPatch): Promise<CalendarEntry>;
  removeHoliday(entryId: string): Promise<void>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 409 the event is not where it was thought. */
export class EventsError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The events API returned ${status}`);
    this.name = 'EventsError';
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
    throw new EventsError(0);
  }
}

export function apiEventsSource(client: ApiClient): EventsSource {
  return {
    async read({ from, to }) {
      const [events, calendar, academic] = await Promise.all([
        reach(() => client.GET('/v1/events', { params: { query: { from, to } } })),
        // Holidays are the calendar's, read for anybody on a campus. Failing to
        // read them leaves the events up rather than the whole screen down.
        client.GET('/v1/calendar', { params: { query: { from, to } } }).catch(() => null),
        // The classes an audience can be narrowed to. Without them the screen
        // still offers the whole campus.
        client.GET('/v1/academic', { params: { query: {} } }).catch(() => null),
      ]);
      // One page for both (S4-WEB-90): somebody with attendance and no events is
      // refused the events and still shown the calendar. Refused both, the page is.
      const calendarOk = Boolean(calendar?.response.ok && calendar.data);
      const eventsAllowed = events.response.status !== 403;
      if (eventsAllowed && (!events.response.ok || !events.data)) throw new EventsError(events.response.status);
      if (!eventsAllowed && !calendarOk) throw new EventsError(403);

      const campuses: Campus[] =
        calendar?.response.ok && calendar.data
          ? calendar.data.campuses.map((c) => ({ id: c.id, name: c.name }))
          : academic?.response.ok && academic.data
            ? academic.data.branches.map((b) => ({ id: b.id, name: b.name }))
            : [];
      const classes: AudienceClass[] =
        academic?.response.ok && academic.data
          ? academic.data.classes
              .filter((c) => c.active)
              .map((c) => ({
                id: c.id,
                branchId: c.branchId,
                name: c.name,
                sections: c.sections.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
              }))
          : [];
      const holidays = calendar?.response.ok && calendar.data ? calendar.data.entries : [];
      // An event that names a campus the calendar did not list is still shown by its id.
      return { from, to, events: eventsAllowed ? (events.data?.events ?? []) : [], holidays, campuses, classes, eventsAllowed };
    },
    async create(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/events', { body: draft }));
      if (!response.ok || !data) throw new EventsError(response.status, said(error));
      return data;
    },
    async update(eventId, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/events/{eventId}', { params: { path: { eventId } }, body: patch }),
      );
      if (!response.ok || !data) throw new EventsError(response.status, said(error));
      return data;
    },
    async publish(eventId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/events/{eventId}/publish', { params: { path: { eventId } } }),
      );
      if (!response.ok || !data) throw new EventsError(response.status, said(error));
      return data;
    },
    async cancel(eventId, reason) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/events/{eventId}/cancel', {
          params: { path: { eventId } },
          body: reason.trim() ? { reason: reason.trim() } : {},
        }),
      );
      if (!response.ok || !data) throw new EventsError(response.status, said(error));
      return data;
    },
    async addHoliday(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/calendar', { body: draft }));
      if (!response.ok || !data) throw new EventsError(response.status, said(error));
      return data;
    },
    async updateHoliday(entryId, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/calendar/{entryId}', { params: { path: { entryId } }, body: patch }),
      );
      if (!response.ok || !data) throw new EventsError(response.status, said(error));
      return data;
    },
    async removeHoliday(entryId) {
      const { error, response } = await reach(() =>
        client.DELETE('/v1/calendar/{entryId}', { params: { path: { entryId } } }),
      );
      if (!response.ok) throw new EventsError(response.status, said(error));
    },
  };
}
