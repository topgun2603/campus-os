import type { ApiClient, components } from '@campus-os/api-client';
import { authedFetch } from '../auth/session.js';

/**
 * The support desk, adoption health and the sandbox reset (S4-API-22; the
 * screens are S4-PLT-02). The school's tickets come from `/v1/support/tickets`,
 * the platform's queue and triage from `/v1/platform/support/...`, health from
 * `/v1/platform/adoption`, the reset from `/v1/platform/tenants/{id}/sandbox-reset`.
 */
export type Ticket = components['schemas']['SupportTicket'];
export type TicketSummary = components['schemas']['SupportTicketSummary'];
export type TicketMessage = components['schemas']['SupportTicketMessage'];
export type TicketAttachment = components['schemas']['SupportAttachment'];
export type RaiseTicket = components['schemas']['RaiseSupportTicket'];
export type SupportQueue = components['schemas']['SupportQueue'];
export type QueuedTicket = components['schemas']['QueuedSupportTicket'];
export type PlatformTicket = components['schemas']['PlatformSupportTicket'];
export type SavedReply = components['schemas']['SavedReply'];
export type AdoptionOverview = components['schemas']['AdoptionOverview'];
export type SchoolAdoption = components['schemas']['SchoolAdoption'];
export type AdoptionComponent = components['schemas']['AdoptionComponent'];
export type ModuleUsageOverview = components['schemas']['ModuleUsageOverview'];
export type SchoolModuleUsage = components['schemas']['SchoolModuleUsage'];
export type SandboxReset = components['schemas']['SandboxReset'];

export type TicketStatus = TicketSummary['status'];

export interface SchoolSupportSource {
  list(): Promise<TicketSummary[]>;
  get(id: string): Promise<Ticket>;
  /** `images`: up to five (S4-WEB-79); with none the call is the JSON one. */
  raise(body: RaiseTicket, images?: readonly File[]): Promise<Ticket>;
  reply(id: string, body: string, images?: readonly File[]): Promise<Ticket>;
  /** One image of a message, fetched with the token for a thumbnail or the preview (S4-WEB-79). */
  attachment?(ticketId: string, attachmentId: string): Promise<Blob>;
  /** How the help was, once the ticket is closed (S4-PLT-33). */
  rate?(id: string, rating: number, comment: string): Promise<Ticket>;
}

export interface PlatformSupportSource {
  queue(): Promise<SupportQueue>;
  get(schoolId: string, id: string): Promise<PlatformTicket>;
  assign(schoolId: string, id: string): Promise<PlatformTicket>;
  reply(schoolId: string, id: string, body: string, images?: readonly File[]): Promise<PlatformTicket>;
  attachment?(schoolId: string, ticketId: string, attachmentId: string): Promise<Blob>;
  close(schoolId: string, id: string, note?: string): Promise<PlatformTicket>;
  // More desk actions (S4-PLT-35). Optional, so a screen or test without them still works.
  assignTo?(schoolId: string, id: string, assigneeId: string): Promise<PlatformTicket>;
  note?(schoolId: string, id: string, body: string): Promise<PlatformTicket>;
  setPriority?(schoolId: string, id: string, priority: 'low' | 'normal' | 'urgent'): Promise<PlatformTicket>;
  waiting?(schoolId: string, id: string): Promise<PlatformTicket>;
  reopen?(schoolId: string, id: string, reason: string): Promise<PlatformTicket>;
  replies?(): Promise<SavedReply[]>;
  saveReply?(id: string | null, title: string, body: string): Promise<SavedReply[]>;
  deleteReply?(id: string): Promise<SavedReply[]>;
  operators?(): Promise<{ id: string; name: string }[]>;
  late?(): Promise<{ ticketId: string; breach: 'no_reply' | 'not_resolved'; minutesOver: number }[]>;
}

export interface AdoptionSource {
  overview(): Promise<AdoptionOverview>;
  /** Module usage per school (S4-PLT-40). Absent, the screen shows adoption health alone. */
  moduleUsage?(): Promise<ModuleUsageOverview>;
  reset(schoolId: string, confirm: string): Promise<SandboxReset>;
}

/**
 * 0 is "never reached the server"; 403 a missing cell (or `not_a_sandbox`);
 * 404 a ticket or school that is not there; 409 a closed ticket
 * (`ticket_closed`) or a sandbox that cannot be deleted (`reset_blocked`);
 * 422 a confirmation that does not match (`confirmation_mismatch`).
 */
export class SupportError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly code: string | null = null,
  ) {
    super(said || `The support API returned ${status}`);
    this.name = 'SupportError';
  }
}

const parse = (status: number, error: unknown): SupportError => {
  const body = error as { message?: string | string[]; code?: string } | undefined;
  const said = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
  return new SupportError(status, said, body?.code ?? null);
};

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new SupportError(0);
  }
}

type Outcome<T> = { data?: T | undefined; error?: unknown; response: Response };
function unwrap<T>(result: Outcome<T>): T {
  if (!result.response.ok || !result.data) throw parse(result.response.status, result.error);
  return result.data;
}

/** A multipart send, for a message that carries images: the text fields and one `images` part each. */
async function sendWithImages<T>(path: string, fields: Record<string, string>, images: readonly File[]): Promise<T> {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  for (const image of images) form.append('images', image, image.name);
  let response: Response;
  try {
    response = await authedFetch(path, { method: 'POST', body: form });
  } catch {
    throw new SupportError(0);
  }
  if (!response.ok) throw parse(response.status, await response.json().catch(() => undefined));
  return (await response.json()) as T;
}

async function fetchImage(path: string): Promise<Blob> {
  let response: Response;
  try {
    response = await authedFetch(path);
  } catch {
    throw new SupportError(0);
  }
  if (!response.ok) throw new SupportError(response.status);
  return response.blob();
}

export function apiSchoolSupportSource(client: ApiClient): SchoolSupportSource {
  return {
    async list() {
      return unwrap(await reach(() => client.GET('/v1/support/tickets'))).items;
    },
    async get(id) {
      return unwrap(await reach(() => client.GET('/v1/support/tickets/{id}', { params: { path: { id } } })));
    },
    async raise(body, images) {
      if (images && images.length > 0) {
        return sendWithImages<Ticket>(
          '/v1/support/tickets',
          { subject: body.subject, body: body.body, ...(body.category ? { category: body.category } : {}), ...(body.priority ? { priority: body.priority } : {}) },
          images,
        );
      }
      return unwrap(await reach(() => client.POST('/v1/support/tickets', { body })));
    },
    async reply(id, body, images) {
      if (images && images.length > 0) return sendWithImages<Ticket>(`/v1/support/tickets/${id}/replies`, { body }, images);
      return unwrap(
        await reach(() => client.POST('/v1/support/tickets/{id}/replies', { params: { path: { id } }, body: { body } })),
      );
    },
    attachment: (ticketId, attachmentId) => fetchImage(`/v1/support/tickets/${ticketId}/attachments/${attachmentId}`),
    async rate(id, rating, comment) {
      return unwrap(
        await reach(() => client.POST('/v1/support/tickets/{id}/rating', { params: { path: { id } }, body: { rating, ...(comment.trim() ? { comment: comment.trim() } : {}) } })),
      );
    },
  };
}

export function apiPlatformSupportSource(client: ApiClient): PlatformSupportSource {
  const path = (schoolId: string, id: string) => ({ params: { path: { schoolId, id } } });
  return {
    async queue() {
      return unwrap(await reach(() => client.GET('/v1/platform/support/tickets')));
    },
    async get(schoolId, id) {
      return unwrap(await reach(() => client.GET('/v1/platform/support/schools/{schoolId}/tickets/{id}', path(schoolId, id))));
    },
    async assign(schoolId, id) {
      return unwrap(
        await reach(() =>
          client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/assign', { ...path(schoolId, id), body: {} }),
        ),
      );
    },
    attachment: (schoolId, ticketId, attachmentId) =>
      fetchImage(`/v1/platform/support/schools/${schoolId}/tickets/${ticketId}/attachments/${attachmentId}`),
    async reply(schoolId, id, body, images) {
      if (images && images.length > 0) {
        return sendWithImages<PlatformTicket>(`/v1/platform/support/schools/${schoolId}/tickets/${id}/replies`, { body }, images);
      }
      return unwrap(
        await reach(() =>
          client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/replies', { ...path(schoolId, id), body: { body } }),
        ),
      );
    },
    assignTo: async (schoolId, id, assigneeId) =>
      unwrap(await reach(() => client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/assign', { ...path(schoolId, id), body: { assigneeId } }))),
    note: async (schoolId, id, body) =>
      unwrap(await reach(() => client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/notes', { ...path(schoolId, id), body: { body } }))),
    setPriority: async (schoolId, id, priority) =>
      unwrap(await reach(() => client.PUT('/v1/platform/support/schools/{schoolId}/tickets/{id}/priority', { ...path(schoolId, id), body: { priority } }))),
    waiting: async (schoolId, id) => unwrap(await reach(() => client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/waiting', path(schoolId, id)))),
    reopen: async (schoolId, id, reason) =>
      unwrap(await reach(() => client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/reopen', { ...path(schoolId, id), body: { reason } }))),
    replies: async () => unwrap(await reach(() => client.GET('/v1/platform/support/replies'))),
    saveReply: async (id, title, body) =>
      unwrap(
        await reach(() =>
          id
            ? client.PUT('/v1/platform/support/replies/{replyId}', { params: { path: { replyId: id } }, body: { title, body } })
            : client.POST('/v1/platform/support/replies', { body: { title, body } }),
        ),
      ),
    deleteReply: async (id) => unwrap(await reach(() => client.DELETE('/v1/platform/support/replies/{replyId}', { params: { path: { replyId: id } } }))),
    operators: async () =>
      unwrap(await reach(() => client.GET('/v1/platform/team'))).members.filter((m) => m.status === 'active').map((m) => ({ id: m.id, name: m.name })),
    late: async () => unwrap(await reach(() => client.GET('/v1/platform/support/times'))).breaches.map((b) => ({ ticketId: b.ticketId, breach: b.breach, minutesOver: b.minutesOver })),
    async close(schoolId, id, note) {
      return unwrap(
        await reach(() =>
          client.POST('/v1/platform/support/schools/{schoolId}/tickets/{id}/close', {
            ...path(schoolId, id),
            body: note?.trim() ? { note } : {},
          }),
        ),
      );
    },
  };
}

export function apiAdoptionSource(client: ApiClient): AdoptionSource {
  return {
    async overview() {
      return unwrap(await reach(() => client.GET('/v1/platform/adoption')));
    },
    async moduleUsage() {
      return unwrap(await reach(() => client.GET('/v1/platform/adoption/modules')));
    },
    async reset(schoolId, confirm) {
      return unwrap(
        await reach(() =>
          client.POST('/v1/platform/tenants/{id}/sandbox-reset', { params: { path: { id: schoolId } }, body: { confirm } }),
        ),
      );
    },
  };
}
