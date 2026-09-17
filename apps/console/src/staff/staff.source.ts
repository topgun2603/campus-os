import type { ApiClient, components, paths } from '@ai-school/api-client';

/**
 * Staff, payroll and leave, from the API.
 *
 * One source for all three because they are one screen and one module -
 * a school grants staff_hr_payroll or it does not, and splitting them
 * would mean three refusals to handle where there is one permission.
 */
export type StaffPage = components['schemas']['StaffPage'];
export type StaffMember = components['schemas']['StaffMember'];
export type PayrollRun = components['schemas']['PayrollRun'];
export type PayrollRunDetail = components['schemas']['PayrollRunDetail'];
export type Payslip = components['schemas']['Payslip'];
export type LeaveRequest = components['schemas']['LeaveRequest'];
export type LeaveType = components['schemas']['LeaveType'];
export type SalaryComponent = components['schemas']['SalaryComponent'];

/*
 * The statuses the contract actually declares, not a `string`.
 *
 * Taken from the generated client rather than retyped: a filter that can
 * send a status the server has never heard of is a filter that silently
 * returns nothing, and the compiler is the cheapest place to catch it.
 */
export type StaffStatus = NonNullable<
  NonNullable<
    NonNullable<paths['/v1/staff']['get']['parameters']>['query']
  >['status']
>;
export type LeaveStatus = NonNullable<
  NonNullable<
    NonNullable<paths['/v1/staff/leave']['get']['parameters']>['query']
  >['status']
>;

export interface StaffQuery {
  branchId?: string | undefined;
  status?: StaffStatus | undefined;
  q?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export type RunVerdict = 'approved' | 'paid' | 'cancelled';
export type LeaveVerdict = 'approved' | 'rejected';

export interface StaffSource {
  register(query: StaffQuery): Promise<StaffPage>;
  runs(branchId?: string): Promise<PayrollRun[]>;
  run(id: string): Promise<PayrollRunDetail>;
  /**
   * Returns nothing.
   *
   * The endpoint answers with the new run's id, but declares no response
   * schema, so the generated client types it as undefined. The screen
   * reloads the list rather than using the id, so this says void instead
   * of asserting a shape the contract does not promise.
   */
  openRun(branchId: string, period: string): Promise<void>;
  decideRun(id: string, status: RunVerdict): Promise<PayrollRunDetail>;
  addPayslip(
    runId: string,
    staffId: string,
    lines: { componentId: string; amountPaise: number }[],
    lopDays?: number,
  ): Promise<PayrollRunDetail>;
  leave(status?: LeaveStatus): Promise<LeaveRequest[]>;
  decideLeave(id: string, status: LeaveVerdict, note?: string): Promise<LeaveRequest>;
  components(): Promise<SalaryComponent[]>;
  leaveTypes(): Promise<LeaveType[]>;
}

export function apiStaffSource(client: ApiClient): StaffSource {
  const ok = <T>(data: T | undefined, response: { ok: boolean; status: number }): T => {
    if (!response.ok || data === undefined) throw new StaffError(response.status);
    return data;
  };

  return {
    async register({ branchId, status, q, page, pageSize }) {
      const r = await client.GET('/v1/staff', {
        params: {
          query: {
            ...(branchId ? { branchId } : {}),
            ...(status ? { status } : {}),
            ...(q ? { q } : {}),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
          },
        },
      });
      return ok(r.data, r.response);
    },

    async runs(branchId) {
      const r = await client.GET('/v1/staff/payroll', {
        params: { query: { ...(branchId ? { branchId } : {}) } },
      });
      return ok(r.data, r.response);
    },

    async run(id) {
      const r = await client.GET('/v1/staff/payroll/{id}', { params: { path: { id } } });
      return ok(r.data, r.response);
    },

    async openRun(branchId, period) {
      const r = await client.POST('/v1/staff/payroll', { body: { branchId, period } });
      if (!r.response.ok) throw new StaffError(r.response.status);
    },

    async decideRun(id, status) {
      const r = await client.POST('/v1/staff/payroll/{id}/status', {
        params: { path: { id } },
        body: { status },
      });
      return ok(r.data, r.response);
    },

    async addPayslip(runId, staffId, lines, lopDays) {
      const r = await client.POST('/v1/staff/payroll/{id}/payslips', {
        params: { path: { id: runId } },
        body: { staffId, lines, ...(lopDays ? { lopDays } : {}) },
      });
      return ok(r.data, r.response);
    },

    async leave(status) {
      const r = await client.GET('/v1/staff/leave', {
        params: { query: { ...(status ? { status } : {}) } },
      });
      return ok(r.data, r.response);
    },

    async decideLeave(id, status, note) {
      const r = await client.POST('/v1/staff/leave/{id}/decision', {
        params: { path: { id } },
        body: { status, ...(note ? { note } : {}) },
      });
      return ok(r.data, r.response);
    },

    async components() {
      const r = await client.GET('/v1/staff/salary-components', {});
      return ok(r.data, r.response);
    },

    async leaveTypes() {
      const r = await client.GET('/v1/staff/leave-types', {});
      return ok(r.data, r.response);
    },
  };
}

/**
 * The status, carried through.
 *
 * 409 is the one that matters here and it means two different things in
 * two places: a paid run that cannot be edited, and leave that overlaps
 * leave somebody already approved. Both are the database refusing, and
 * both are a sentence rather than a failure.
 */
export class StaffError extends Error {
  constructor(readonly status: number) {
    super(`The staff API returned ${status}`);
    this.name = 'StaffError';
  }
}
