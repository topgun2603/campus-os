import type { ApiClient, components } from '@ai-school/api-client';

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

export interface FeesSource {
  heads(): Promise<FeeHead[]>;
  addHead(head: { key: string; name: string; concessionable?: boolean }): Promise<FeeHead[]>;
  structures(query: StructureQuery): Promise<FeeStructure[]>;
  structure(id: string): Promise<FeeStructureDetail>;
  create(body: NewStructure): Promise<FeeStructureDetail>;
  setLines(id: string, lines: GridLine[]): Promise<FeeStructureDetail>;
  decide(id: string, status: StructureStatus): Promise<FeeStructureDetail>;
}

export function apiFeesSource(client: ApiClient): FeesSource {
  const ok = <T>(data: T | undefined, response: Response): T => {
    if (!response.ok || data === undefined) throw new FeesError(response.status);
    return data;
  };

  return {
    async heads() {
      const { data, response } = await client.GET('/v1/fees/heads', {});
      return ok(data, response);
    },

    /*
     * Optional fields are omitted rather than sent as undefined.
     *
     * `exactOptionalPropertyTypes` is on, and it is the compiler
     * holding a real distinction: "the caller said nothing" and "the
     * caller said undefined" are different requests, and JSON only has
     * the first.
     */
    async addHead(head) {
      const { data, response } = await client.POST('/v1/fees/heads', {
        body: {
          key: head.key,
          name: head.name,
          ...(head.concessionable === undefined ? {} : { concessionable: head.concessionable }),
        },
      });
      return ok(data, response);
    },

    async structures(query) {
      const { data, response } = await client.GET('/v1/fees/structures', {
        params: {
          query: {
            ...(query.branchId ? { branchId: query.branchId } : {}),
            ...(query.academicYear ? { academicYear: query.academicYear } : {}),
            ...(query.status ? { status: query.status } : {}),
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
          ...(body.classId === undefined ? {} : { classId: body.classId }),
          ...(body.instalments === undefined ? {} : { instalments: body.instalments }),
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
            ...(line.dueOn === undefined ? {} : { dueOn: line.dueOn }),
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
  };
}

export class FeesError extends Error {
  constructor(readonly status: number) {
    super(`The fee structure API returned ${status}`);
    this.name = 'FeesError';
  }
}
