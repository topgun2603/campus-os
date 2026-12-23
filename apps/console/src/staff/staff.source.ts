import type { ApiClient, components, paths } from '@campus-os/api-client';
import { authedFetch } from '../auth/session.js';
import { payslipPrintPath, type PayslipPrintOptions, type PayslipPrintTarget } from './payslip-print.js';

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
export type LeavePage = components['schemas']['LeavePage'];
export type LeaveType = components['schemas']['LeaveType'];
export type SalaryComponent = components['schemas']['SalaryComponent'];
export type SalaryComponentView = components['schemas']['SalaryComponentView'];
export type SalaryLine = components['schemas']['SalaryLine'];
export type NewSalaryLine = components['schemas']['SetSalaryLine'];
export type DraftedPayroll = components['schemas']['DraftedPayroll'];
export type NewSalaryComponent = components['schemas']['AddSalaryComponent'];
export type SalaryComponentChange = components['schemas']['AmendSalaryComponent'];
export type StaffLogin = components['schemas']['StaffLogin'];
export type CreateStaff = components['schemas']['CreateStaff'];
export type UpdateStaff = components['schemas']['UpdateStaff'];
export type StaffDocument = components['schemas']['StaffDocument'];
export type StaffFormOptions = components['schemas']['StaffFormOptions'];
export type StaffFormOption = components['schemas']['StaffFormOption'];
export type StaffImportRow = components['schemas']['ImportStaffRow'];
export type StaffImportResult = components['schemas']['StaffImportResult'];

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
  /** teaching, administration, support or transport. */
  category?: string | undefined;
  department?: string | undefined;
  designation?: string | undefined;
  /** true: only people who can sign in; false: only those who cannot. */
  hasLogin?: boolean | undefined;
  /** One of the columns the API orders by; name when left out. */
  sort?: StaffSort | undefined;
  desc?: boolean | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

/** The columns the register can be ordered by, taken from the contract. */
export type StaffSort = NonNullable<
  NonNullable<NonNullable<paths['/v1/staff']['get']['parameters']>['query']>['sort']
>;

export type RunVerdict = 'approved' | 'paid' | 'cancelled';
export type LeaveVerdict = 'approved' | 'rejected';

/** What the Leave tab asks for. Days are YYYY-MM-DD, both ends inclusive. */
export interface LeaveFilter {
  status?: LeaveStatus | undefined;
  from?: string | undefined;
  to?: string | undefined;
  page?: number | undefined;
  pageSize?: number | undefined;
}

export interface StaffSource {
  register(query: StaffQuery): Promise<StaffPage>;
  /** Adds somebody to the register (S3-API-61 reuses POST /v1/staff). Answers with the new id. */
  addStaff(body: CreateStaff): Promise<{ id: string }>;
  /**
   * A spreadsheet of staff, all or nothing (S4-WEB-120). With dryRun the
   * import runs and is rolled back, so the preview is the server's verdict.
   * Optional so a source without it hides the button rather than breaking.
   */
  importStaff?(rows: StaffImportRow[], dryRun: boolean): Promise<StaffImportResult>;
  /** The Settings lists the add and edit dialog chooses from (S4-API-77). */
  formOptions(): Promise<StaffFormOptions>;
  /** The path of a person's photograph, versioned so a new one is a new key. Fetch it with the token. */
  photoPath(id: string, version?: string | null): string;
  setPhoto(id: string, file: File): Promise<void>;
  removePhoto(id: string): Promise<void>;
  documents(id: string): Promise<StaffDocument[]>;
  /** Uploads one certificate; answers with the updated list. */
  addDocument(id: string, file: File, docType: string, title?: string): Promise<StaffDocument[]>;
  removeDocument(id: string, documentId: string): Promise<StaffDocument[]>;
  /** The bytes of one certificate, fetched with the token, for the preview. */
  documentFile(id: string, documentId: string): Promise<Blob>;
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
  /** A page of leave, newest first; a request is in from-to when any of its days is. */
  leave(query?: LeaveFilter): Promise<LeavePage>;
  decideLeave(id: string, status: LeaveVerdict, note?: string): Promise<LeaveRequest>;
  components(): Promise<SalaryComponent[]>;
  /**
   * The salary structure as Settings shapes it (S4-API-95): retired ones too,
   * and whether each is in use. Admin on payroll; every write answers with the
   * whole list, so the screen never assembles it.
   */
  manageComponents(): Promise<SalaryComponentView[]>;
  addComponent(body: NewSalaryComponent): Promise<SalaryComponentView[]>;
  /** The usual Indian set, only the ones the school lacks. */
  addUsualComponents(): Promise<SalaryComponentView[]>;
  amendComponent(id: string, body: SalaryComponentChange): Promise<SalaryComponentView[]>;
  orderComponents(ids: string[]): Promise<SalaryComponentView[]>;
  /** 409 once it is on a payslip or a salary: retire it instead. */
  deleteComponent(id: string): Promise<void>;
  /** What one person is paid, per component: current and ended lines (S4-API-96). */
  salary(staffId: string): Promise<SalaryLine[]>;
  addSalary(staffId: string, body: NewSalaryLine): Promise<SalaryLine[]>;
  /** Ends a line on a day: how a raise keeps the old figure's history. */
  endSalary(staffId: string, lineId: string, effectiveTo: string): Promise<SalaryLine[]>;
  /** A line entered by mistake. */
  removeSalary(staffId: string, lineId: string): Promise<SalaryLine[]>;
  /** Everyone on the run's campus roll, from what they are paid; who has no salary comes back named. */
  draftRun(runId: string): Promise<DraftedPayroll>;
  /** A printable payslip page, or a whole run's (S4-WEB-158): the API's HTML, to show and print. */
  printPayslips(target: PayslipPrintTarget, options: PayslipPrintOptions): Promise<string>;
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

  /** The server's sentence from a failed multipart upload. */
  const uploadRefusal = async (res: Response): Promise<StaffError> => {
    const body = (await res.json().catch(() => null)) as { message?: string | string[] } | null;
    const message = Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
    return new StaffError(res.status, message);
  };

  return {
    async register({ branchId, status, q, category, department, designation, hasLogin, sort, desc, page, pageSize }) {
      const r = await client.GET('/v1/staff', {
        params: {
          query: {
            ...(branchId ? { branchId } : {}),
            ...(status ? { status } : {}),
            ...(q ? { q } : {}),
            ...(category ? { category } : {}),
            ...(department ? { department } : {}),
            ...(designation ? { designation } : {}),
            ...(hasLogin !== undefined ? { hasLogin } : {}),
            ...(sort ? { sort } : {}),
            ...(desc ? { desc } : {}),
            ...(page ? { page } : {}),
            ...(pageSize ? { pageSize } : {}),
          },
        },
      });
      return ok(r.data, r.response);
    },

    async importStaff(rows, dryRun) {
      const r = await client.POST('/v1/staff/import', { body: { rows, dryRun } });
      if (!r.response.ok) throw await refusal(r);
      return ok(r.data, r.response);
    },

    async addStaff(body) {
      const r = await client.POST('/v1/staff', { body });
      if (!r.response.ok) throw await refusal(r);
      // The contract declares no body for the 201, but the server answers { id }.
      const said = (r.data as { id?: string } | undefined)?.id;
      if (said) return { id: said };
      // Belt and braces: find the person just added by their number.
      const found = await client.GET('/v1/staff', {
        params: { query: { branchId: body.branchId, q: body.employeeNo } },
      });
      const match = found.data?.items.find((m) => m.employeeNo === body.employeeNo);
      if (!match) throw new StaffError(500);
      return { id: match.id };
    },

    async formOptions() {
      const r = await client.GET('/v1/staff/form-options', {});
      return ok(r.data, r.response);
    },

    photoPath(id, version) {
      return `/v1/staff/${id}/photo${version ? `?v=${encodeURIComponent(version)}` : ''}`;
    },

    async setPhoto(id, file) {
      const form = new FormData();
      form.append('photo', file);
      const res = await authedFetch(`/v1/staff/${id}/photo`, { method: 'POST', body: form });
      if (!res.ok) throw await uploadRefusal(res);
    },

    async removePhoto(id) {
      const r = await client.DELETE('/v1/staff/{id}/photo', { params: { path: { id } } });
      if (!r.response.ok) throw await refusal(r);
    },

    async documents(id) {
      const r = await client.GET('/v1/staff/{id}/documents', { params: { path: { id } } });
      return ok(r.data, r.response);
    },

    async addDocument(id, file, docType, title) {
      const form = new FormData();
      form.append('file', file);
      form.append('docType', docType);
      if (title && title.trim()) form.append('title', title.trim());
      const res = await authedFetch(`/v1/staff/${id}/documents`, { method: 'POST', body: form });
      if (!res.ok) throw await uploadRefusal(res);
      return (await res.json()) as StaffDocument[];
    },

    async removeDocument(id, documentId) {
      const r = await client.DELETE('/v1/staff/{id}/documents/{documentId}', {
        params: { path: { id, documentId } },
      });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async printPayslips(target, options) {
      let res: Response;
      try {
        res = await authedFetch(payslipPrintPath(target, options));
      } catch {
        throw new StaffError(0);
      }
      if (!res.ok) throw new StaffError(res.status);
      return res.text();
    },

    async documentFile(id, documentId) {
      const res = await authedFetch(`/v1/staff/${id}/documents/${documentId}/file`);
      if (!res.ok) throw new StaffError(res.status);
      return res.blob();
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

    async leave(query = {}) {
      // Only what was given: an empty from would be a 400, not "any day".
      const given = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== ''));
      const r = await client.GET('/v1/staff/leave', { params: { query: given } });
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

    async manageComponents() {
      const r = await client.GET('/v1/staff/salary-components/manage', {});
      return ok(r.data, r.response);
    },

    async addComponent(body) {
      const r = await client.POST('/v1/staff/salary-components', { body });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async addUsualComponents() {
      const r = await client.POST('/v1/staff/salary-components/usual', {});
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async amendComponent(id, body) {
      const r = await client.PATCH('/v1/staff/salary-components/{id}', { params: { path: { id } }, body });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async orderComponents(ids) {
      const r = await client.PUT('/v1/staff/salary-components/order', { body: { ids } });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async deleteComponent(id) {
      const r = await client.DELETE('/v1/staff/salary-components/{id}', { params: { path: { id } } });
      if (!r.response.ok) throw await refusal(r);
    },

    async salary(staffId) {
      const r = await client.GET('/v1/staff/{id}/salary', { params: { path: { id: staffId } } });
      return ok(r.data, r.response);
    },

    async addSalary(staffId, body) {
      const r = await client.POST('/v1/staff/{id}/salary', { params: { path: { id: staffId } }, body });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async endSalary(staffId, lineId, effectiveTo) {
      const r = await client.PATCH('/v1/staff/{id}/salary/{lineId}', {
        params: { path: { id: staffId, lineId } },
        body: { effectiveTo },
      });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async removeSalary(staffId, lineId) {
      const r = await client.DELETE('/v1/staff/{id}/salary/{lineId}', { params: { path: { id: staffId, lineId } } });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
    },

    async draftRun(runId) {
      const r = await client.POST('/v1/staff/payroll/{id}/draft', { params: { path: { id: runId } } });
      if (!r.response.ok || !r.data) throw await refusal(r);
      return r.data;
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
