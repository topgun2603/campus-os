import type { ApiClient, components } from '@ai-school/api-client';

/**
 * The timetable, from `/v1/timetable` and `/v1/calendar` (S3-WEB-01).
 *
 * `status` 0 is "never reached the server". The API's own sentence on a 400,
 * 403 or 409 is carried in `said`, because the contract does not enumerate
 * them ("Ramesh Iyer is already teaching 9-A then"). A 422 from the solver
 * carries the rules that collide in `conflicts`.
 */
export type TimetableGrid = components['schemas']['TimetableGrid'];
export type TimetableEntry = components['schemas']['TimetableEntry'];
export type Period = components['schemas']['Period'];
export type Substitution = components['schemas']['Substitution'];
export type SubstituteRanking = components['schemas']['SubstituteRanking'];
export type SubstituteCandidate = components['schemas']['SubstituteCandidate'];
export type TimetableProposal = components['schemas']['TimetableProposal'];
export type SolverConflict = components['schemas']['SolverConflict'];

export interface Scope {
  branchId: string;
  academicYear: string;
}

export interface TimetableSource {
  grid(scope: Scope): Promise<TimetableGrid>;
  /** The campus's weekly off days (ISO weekdays). Null when the calendar could not be read: the screen then assumes Sunday. */
  offDays(branchId: string): Promise<number[] | null>;
  covers(branchId: string, onDate: string): Promise<Substitution[]>;
  rank(substitutionId: string): Promise<SubstituteRanking>;
  assign(substitutionId: string, staffId: string, note?: string): Promise<Substitution>;
  cancel(substitutionId: string): Promise<Substitution>;
  proposals(scope: Scope): Promise<TimetableProposal[]>;
  /** Re-solve: asks the solver for a week. Changes nothing until a person commits it. */
  solve(scope: Scope, days: number[]): Promise<TimetableProposal>;
  commit(proposalId: string): Promise<TimetableProposal>;
  discard(proposalId: string): Promise<TimetableProposal>;
}

export class TimetableError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly conflicts: readonly SolverConflict[] = [],
    readonly outcome: 'infeasible' | 'timeout' | null = null,
  ) {
    super(said || `The timetable API returned ${status}`);
    this.name = 'TimetableError';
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
    throw new TimetableError(0);
  }
}

export function apiTimetableSource(client: ApiClient): TimetableSource {
  return {
    async grid(scope) {
      const { data, response } = await reach(() => client.GET('/v1/timetable', { params: { query: scope } }));
      if (!response.ok || !data) throw new TimetableError(response.status);
      return data;
    },
    async offDays(branchId) {
      try {
        const { data, response } = await client.GET('/v1/calendar');
        if (!response.ok || !data) return null;
        return data.weeks.find((w) => w.branchId === branchId)?.offDays ?? null;
      } catch {
        return null;
      }
    },
    async covers(branchId, onDate) {
      const { data, response } = await reach(() =>
        client.GET('/v1/timetable/substitutions', { params: { query: { branchId, onDate } } }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status);
      return data.items;
    },
    async rank(id) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/timetable/substitutions/{id}/candidates', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status, said(error));
      return data;
    },
    async assign(id, substituteStaffId, note) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/timetable/substitutions/{id}/assign', {
          params: { path: { id } },
          body: { substituteStaffId, ...(note ? { note } : {}) },
        }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status, said(error));
      return data;
    },
    async cancel(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/timetable/substitutions/{id}/cancel', { params: { path: { id } }, body: {} }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status, said(error));
      return data;
    },
    async proposals(scope) {
      const { data, response } = await reach(() =>
        client.GET('/v1/timetable/proposals', { params: { query: scope } }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status);
      return data.items;
    },
    async solve(scope, days) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/timetable/proposals', { body: { ...scope, days, maxPerDay: 2, timeLimitSeconds: 10 } }),
      );
      if (!response.ok || !data) {
        const body = error as { conflicts?: SolverConflict[]; outcome?: 'infeasible' | 'timeout' } | undefined;
        throw new TimetableError(response.status, said(error), body?.conflicts ?? [], body?.outcome ?? null);
      }
      return data;
    },
    async commit(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/timetable/proposals/{id}/commit', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status, said(error));
      return data;
    },
    async discard(id) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/timetable/proposals/{id}/discard', { params: { path: { id } } }),
      );
      if (!response.ok || !data) throw new TimetableError(response.status, said(error));
      return data;
    },
  };
}
