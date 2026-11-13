import type { ApiClient } from '@campus-os/api-client';

/**
 * People and access (S4-WEB-61): everyone with a login at this school, and the
 * roles each holds with their reach. `/v1/people` (S4-API-63).
 *
 * The types are written by hand because the endpoints were built beside this
 * screen and are not in the generated schema yet; swap them for
 * `components['schemas'][...]` once the client is regenerated.
 */
export interface Grant {
  id: string;
  roleId: string;
  roleKey: string;
  roleName: string;
  campusId: string | null;
  campusName: string | null;
  classIds: string[];
  subjectIds: string[];
  ownSections: boolean;
  validUntil: string | null;
  grantedAt: string;
}

export interface Person {
  userId: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: 'active' | 'disabled';
  lastSignInAt: string | null;
  staffId: string | null;
  grants: Grant[];
}

export interface PeoplePage {
  items: Person[];
  nextCursor: string | null;
}

export interface GrantableRole {
  id: string;
  key: string;
  name: string;
  description: string | null;
  grantable: boolean;
  why: string | null;
}

export interface Reach {
  campusId?: string | null;
  classIds?: string[];
  subjectIds?: string[];
  ownSections?: boolean;
}

export interface NewPerson {
  name: string;
  phone?: string;
  email?: string;
  staffId?: string;
  roleId?: string;
  reach?: Reach;
}

/** A new person, and the one-time password when the login has an email to sign in with. */
export interface CreatedPerson extends Person {
  temporaryPassword?: string | null;
}

/** The new sign-in after a reset: shown once, never stored. */
export interface PasswordReset {
  temporaryPassword: string;
  login: string;
}

/** Only what changed; `null` clears the phone or email. */
export interface PersonChanges {
  name?: string;
  phone?: string | null;
  email?: string | null;
}

export interface NewGrant {
  roleId: string;
  reach?: Reach;
  validUntil?: string;
}

/** A class a grant can be limited to. */
export interface ClassChoice {
  id: string;
  name: string;
  branchId: string;
}

/** What the list, and its download, are asked for. `from` is inclusive and `to` exclusive, both instants. */
export interface PeopleFilters {
  q?: string;
  from?: string;
  to?: string;
}

/** A file the API built, ready to save. */
export interface Download {
  blob: Blob;
  filename: string;
}

export interface PeopleSource {
  list(query: PeopleFilters & { cursor?: string; limit?: number }): Promise<PeoplePage>;
  /** The same filters as a CSV (S4-API-82). `too_many_rows` (422) carries a sentence in `detail`. */
  exportCsv(query: PeopleFilters): Promise<Download>;
  grantableRoles(): Promise<GrantableRole[]>;
  /** Classes of the current year, for "particular classes". Empty when unavailable. */
  classes(): Promise<ClassChoice[]>;
  create(body: NewPerson): Promise<CreatedPerson>;
  /** Signs them out everywhere and returns a new temporary password. `no_email`: nothing to sign in with. */
  resetPassword(userId: string): Promise<PasswordReset>;
  /** Stops the login working and signs them out. `last_admin`, `not_yourself`, `above_your_own`. */
  disable(userId: string): Promise<Person>;
  enable(userId: string): Promise<Person>;
  /** Name, mobile and email; `null` clears one. Changing a mobile or email signs them out everywhere. */
  update(userId: string, body: PersonChanges): Promise<Person>;
  grant(userId: string, body: NewGrant): Promise<Grant>;
  revoke(userId: string, grantId: string): Promise<void>;
}

/**
 * 0 never reached the server. `code` is the API's own word: `person_exists`
 * (with `userId`), `already_granted`, `above_your_own`, `last_admin`,
 * `own_admin`; a 422 is a campus or class that is not this school's.
 */
export class PeopleError extends Error {
  constructor(
    readonly status: number,
    readonly code: string = '',
    readonly userId: string | null = null,
    /** The API's own sentence, where it wrote one for a person to read. */
    readonly detail: string | null = null,
  ) {
    super(code || `The people API returned ${status}`);
    this.name = 'PeopleError';
  }
}

type Fetcher = (path: string, init?: RequestInit) => Promise<Response>;

/**
 * The endpoints are called by path through the same authenticated fetch the
 * other not-yet-generated calls use (`authedFetch`), so the base URL, the
 * bearer token and a refreshed session are the console's own. `client` is
 * only used for the classes read, which is generated.
 */
export function apiPeopleSource(fetcher: Fetcher, client?: ApiClient, base = '/v1/people'): PeopleSource {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      response = await fetcher(path, {
        ...init,
        ...(init.body ? { headers: { 'content-type': 'application/json' } } : {}),
      });
    } catch {
      throw new PeopleError(0);
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { code?: unknown; userId?: unknown; message?: unknown };
      const code = typeof body.code === 'string' ? body.code : typeof body.message === 'string' ? body.message : '';
      throw new PeopleError(
        response.status,
        code,
        typeof body.userId === 'string' ? body.userId : null,
        typeof body.message === 'string' ? body.message : null,
      );
    }
    return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
  }
  const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

  return {
    list({ q, from, to, cursor, limit }) {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      if (cursor) params.set('cursor', cursor);
      if (limit) params.set('limit', String(limit));
      const qs = params.toString();
      return call<PeoplePage>(`${base}${qs ? `?${qs}` : ''}`);
    },
    async exportCsv({ q, from, to }) {
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (from) params.set('from', from);
      if (to) params.set('to', to);
      const qs = params.toString();
      let response: Response;
      try {
        response = await fetcher(`${base}/export${qs ? `?${qs}` : ''}`);
      } catch {
        throw new PeopleError(0);
      }
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { code?: unknown; message?: unknown };
        throw new PeopleError(
          response.status,
          typeof body.code === 'string' ? body.code : '',
          null,
          typeof body.message === 'string' ? body.message : null,
        );
      }
      return { blob: await response.blob(), filename: filenameOf(response, 'people.csv') };
    },
    async grantableRoles() {
      return (await call<{ items: GrantableRole[] }>(`${base}/grantable-roles`)).items;
    },
    async classes() {
      if (!client) return [];
      try {
        const { data } = await client.GET('/v1/academic', {});
        return (data?.classes ?? []).filter((c) => c.active).map((c) => ({ id: c.id, name: c.name, branchId: c.branchId }));
      } catch {
        return [];
      }
    },
    create: (body) => call<CreatedPerson>(base, json(body)),
    resetPassword: (userId) => call<PasswordReset>(`${base}/${encodeURIComponent(userId)}/password-reset`, { method: 'POST' }),
    disable: (userId) => call<Person>(`${base}/${encodeURIComponent(userId)}/disable`, { method: 'POST' }),
    enable: (userId) => call<Person>(`${base}/${encodeURIComponent(userId)}/enable`, { method: 'POST' }),
    update: (userId, body) => call<Person>(`${base}/${encodeURIComponent(userId)}`, { method: 'PATCH', body: JSON.stringify(body) }),
    grant: (userId, body) => call<Grant>(`${base}/${encodeURIComponent(userId)}/grants`, json(body)),
    async revoke(userId, grantId) {
      await call<void>(`${base}/${encodeURIComponent(userId)}/grants/${encodeURIComponent(grantId)}`, { method: 'DELETE' });
    },
  };
}

/**
 * People of one school, from the platform (S4-PLT-66): the same shapes under
 * `/v1/platform/schools/{id}/people`, on the operator's own token. Classes are
 * empty: `/v1/academic` answers with the caller's own school, which is not this
 * one, so the class picker says none are set up until the platform API offers
 * them.
 */
export function platformSchoolPeopleSource(fetcher: Fetcher, schoolId: string): PeopleSource {
  return apiPeopleSource(fetcher, undefined, `/v1/platform/schools/${encodeURIComponent(schoolId)}/people`);
}

/** The name the API gave the file, or ours. */
export function filenameOf(response: Response, fallback: string): string {
  const match = /filename="?([^";]+)"?/i.exec(response.headers.get('content-disposition') ?? '');
  return match?.[1] ?? fallback;
}

/**
 * The instants a date range means: From is the start of that day in India and
 * To is the start of the day after it, because the API's `to` is exclusive and
 * a person picking 30 June means to include it.
 */
export function rangeOf(from: string, to: string): { from?: string; to?: string } {
  const out: { from?: string; to?: string } = {};
  if (from) out.from = new Date(`${from}T00:00:00+05:30`).toISOString();
  if (to) out.to = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000).toISOString();
  return out;
}
