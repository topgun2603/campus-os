import type { ApiClient, components } from '@campus-os/api-client';

/**
 * What a school decided to charge.
 *
 * Its own source rather than part of the finance one, for the same
 * reason it is its own screen: `fee_structure` and `invoicing_payments`
 * are two permissions, and a console that fetched both together would
 * make a clerk's screen fail on the half they cannot see.
 */
export type FeeHead = components['schemas']['FeeHead'];
export type FeeStructure = components['schemas']['FeeStructure'];
export type FeeStructureDetail = components['schemas']['FeeStructureDetail'];
export type FeeStructureLine = components['schemas']['FeeStructureLine'];
export type ConcessionScheme = components['schemas']['ConcessionScheme'];
export type PriceableClass = components['schemas']['PriceableClass'];
export type StructuresActivated = components['schemas']['StructuresActivated'];

export type StructureStatus = 'draft' | 'active' | 'archived';

export interface StructureQuery {
  branchId?: string | undefined;
  academicYear?: string | undefined;
  status?: StructureStatus | undefined;
}

export interface NewStructure {
  branchId: string;
  academicYear: string;
  name: string;
  classId?: string | undefined;
  instalments?: number | undefined;
}

export interface GridLine {
  feeHeadId: string;
  instalmentNo: number;
  amountPaise: number;
  dueOn?: string | undefined;
}

export interface NewScheme {
  name: string;
  kind: string;
  description?: string | undefined;
  percent?: number | undefined;
  amountPaise?: number | undefined;
  feeHeadId?: string | undefined;
  active?: boolean | undefined;
}

export interface FeesSource {
  heads(): Promise<FeeHead[]>;
  addHead(head: { key: string; name: string; concessionable?: boolean }): Promise<FeeHead[]>;
  structures(query: StructureQuery): Promise<FeeStructure[]>;
  structure(id: string): Promise<FeeStructureDetail>;
  create(body: NewStructure): Promise<FeeStructureDetail>;
  setLines(id: string, lines: GridLine[]): Promise<FeeStructureDetail>;
  decide(id: string, status: StructureStatus): Promise<FeeStructureDetail>;
  /** Puts several drafts in force at once; what cannot go comes back in `skipped`. */
  activateMany(ids: readonly string[]): Promise<StructuresActivated>;
  duplicate(
    id: string,
    body: { classId: string; name?: string | undefined; upliftPercent?: number | undefined },
  ): Promise<FeeStructureDetail>;
  remove(id: string): Promise<void>;
  classes(): Promise<PriceableClass[]>;
  schemes(): Promise<ConcessionScheme[]>;
  addScheme(body: NewScheme): Promise<ConcessionScheme[]>;
  updateScheme(id: string, body: NewScheme): Promise<ConcessionScheme[]>;
  removeScheme(id: string): Promise<ConcessionScheme[]>;
}

/*
 * Optional fields are omitted rather than sent as undefined.
 *
 * `exactOptionalPropertyTypes` is on, and it is the compiler holding a
 * real distinction: "the caller said nothing" and "the caller said
 * undefined" are different requests, and JSON only has the first.
 */
const some = <T,>(key: string, value: T | undefined): Record<string, T> =>
  value === undefined ? {} : { [key]: value };

export function apiFeesSource(client: ApiClient): FeesSource {
  const ok = <T,>(data: T | undefined, response: Response): T => {
    if (!response.ok || data === undefined) throw new FeesError(response.status);
    return data;
  };

  const schemeBody = (body: NewScheme) => ({
    name: body.name,
    kind: body.kind,
    ...some('description', body.description),
    ...some('percent', body.percent),
    ...some('amountPaise', body.amountPaise),
    ...some('feeHeadId', body.feeHeadId),
    ...some('active', body.active),
  });

  return {
    async heads() {
      const { data, response } = await client.GET('/v1/fees/heads', {});
      return ok(data, response);
    },

    async addHead(head) {
      const { data, response } = await client.POST('/v1/fees/heads', {
        body: { key: head.key, name: head.name, ...some('concessionable', head.concessionable) },
      });
      return ok(data, response);
    },

    async structures(query) {
      const { data, response } = await client.GET('/v1/fees/structures', {
        params: {
          query: {
            ...some('branchId', query.branchId),
            ...some('academicYear', query.academicYear),
            ...some('status', query.status),
          },
        },
      });
      return ok(data, response);
    },

    async structure(id) {
      const { data, response } = await client.GET('/v1/fees/structures/{id}', {
        params: { path: { id } },
      });
      return ok(data, response);
    },

    async create(body) {
      const { data, response } = await client.POST('/v1/fees/structures', {
        body: {
          branchId: body.branchId,
          academicYear: body.academicYear,
          name: body.name,
          ...some('classId', body.classId),
          ...some('instalments', body.instalments),
        },
      });
      return ok(data, response);
    },

    async setLines(id, lines) {
      const { data, response } = await client.POST('/v1/fees/structures/{id}/lines', {
        params: { path: { id } },
        body: {
          lines: lines.map((line) => ({
            feeHeadId: line.feeHeadId,
            instalmentNo: line.instalmentNo,
            amountPaise: line.amountPaise,
            ...some('dueOn', line.dueOn),
          })),
        },
      });
      return ok(data, response);
    },

    async decide(id, status) {
      const { data, response } = await client.POST('/v1/fees/structures/{id}/status', {
        params: { path: { id } },
        body: { status },
      });
      return ok(data, response);
    },

    async activateMany(ids) {
      const { data, response } = await client.POST('/v1/fees/structures/activate', {
        body: { ids: [...ids] },
      });
      return ok(data, response);
    },

    async duplicate(id, body) {
      const { data, response } = await client.POST('/v1/fees/structures/{id}/duplicate', {
        params: { path: { id } },
        body: {
          classId: body.classId,
          ...some('name', body.name),
          ...some('upliftPercent', body.upliftPercent),
        },
      });
      return ok(data, response);
    },

    async remove(id) {
      const { response } = await client.DELETE('/v1/fees/structures/{id}', {
        params: { path: { id } },
      });
      if (!response.ok) throw new FeesError(response.status);
    },

    async classes() {
      const { data, response } = await client.GET('/v1/fees/classes', {});
      return ok(data, response);
    },

    async schemes() {
      const { data, response } = await client.GET('/v1/fees/schemes', {});
      return ok(data, response);
    },

    async addScheme(body) {
      const { data, response } = await client.POST('/v1/fees/schemes', { body: schemeBody(body) });
      return ok(data, response);
    },

    async updateScheme(id, body) {
      const { data, response } = await client.PUT('/v1/fees/schemes/{id}', {
        params: { path: { id } },
        body: schemeBody(body),
      });
      return ok(data, response);
    },

    async removeScheme(id) {
      const { data, response } = await client.DELETE('/v1/fees/schemes/{id}', {
        params: { path: { id } },
      });
      return ok(data, response);
    },
  };
}

export class FeesError extends Error {
  constructor(readonly status: number) {
    super(`The fee structure API returned ${status}`);
    this.name = 'FeesError';
  }
}
