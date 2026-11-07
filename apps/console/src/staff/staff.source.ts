import type { ApiClient, components, paths } from '@campus-os/api-client';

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
export type StaffLogin = components['schemas']['StaffLogin'];
export type CreateStaff = components['schemas']['CreateStaff'];
export type UpdateStaff = components['schemas']['UpdateStaff'];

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
  /** Adds somebody to the register (S3-API-61 reuses POST /v1/staff). */
  addStaff(body: CreateStaff): Promise<void>;
  /** Corrects a record, or marks somebody on leave or left. */
  updateStaff(id: string, body: UpdateStaff): Promise<StaffMember>;
  /** Deletes an entry made by mistake; 409 when records hang off it. */
  deleteStaff(id: string, reason: string): Promise<void>;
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
  /** Their app login: the phone they sign in to the teacher app with (S3-API-13). */
  login(id: string): Promise<StaffLogin>;
  /** Sets or confirms that phone, making a login if they have none. */
  setLoginPhone(id: string, phone: string, sendWelcome: boolean): Promise<StaffLogin>;
}

export function apiStaffSource(client: ApiClient): StaffSource {
  const ok = <T>(data: T | undefined, response: { ok: boolean; status: number }): T => {
    if (!response.ok || data === undefined) throw new StaffError(response.status);
    return data;
  };

  /** The server's own sentence, which is the useful part of a 409 or a 422. */
  const refusal = async (r: { response: { status: number }; error?: unknown }): Promise<StaffError> => {
    const body = r.error as { message?: string | string[] } | undefined;
    const message = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
    return new StaffError(r.response.status, message);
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

    async addStaff(body) {
      const r = await client.POST('/v1/staff', { body });
      if (!r.response.ok) throw await refusal(r);
    },

    async updateStaff(id, body) {
      const r = await client.PATCH('/v1/staff/{id}', { params: { path: { id } }, body });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async deleteStaff(id, reason) {
      const r = await client.DELETE('/v1/staff/{id}', {
        params: { path: { id } },
        body: { reason },
      });
      if (!r.response.ok) throw await refusal(r);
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

    async login(id) {
      const r = await client.GET('/v1/staff/{id}/login', { params: { path: { id } } });
      return ok(r.data, r.response);
    },

    async setLoginPhone(id, phone, sendWelcome) {
      const r = await client.PUT('/v1/staff/{id}/login-phone', {
        params: { path: { id } },
        body: { phone, sendWelcome },
      });
      // The server's sentence is the useful part of a 409 here: the number
      // is somebody else's login, and only the person typing can fix that.
      if (!r.response.ok || !r.data) {
        const body = r.error as { message?: string | string[] } | undefined;
        const message = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
        throw new StaffError(r.response.status, message);
      }
      return r.data;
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
  constructor(
    readonly status: number,
    message = '',
  ) {
    super(message || `The staff API returned ${status}`);
    this.name = 'StaffError';
  }
}
