import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Parental consent evidence, from `/v1/consent` (S4-API-06 and S4-API-91; the
 * screen is S4-WEB-11 and S4-WEB-86, ADR-0018).
 *
 * The school is the data fiduciary and collects consent; the platform records
 * the evidence the school supplies. So this file only says what to ask for. It
 * never decides whether a date is acceptable: the API refuses a future date
 * (422) or one before a record already on file (409), and says why in its own
 * words, which `ConsentError.said` carries to the screen.
 */
export type ConsentRegisterPage = components['schemas']['ConsentRegisterPage'];
export type ConsentRegisterRow = components['schemas']['ConsentRegisterRow'];
export type ConsentSectionCount = components['schemas']['ConsentSectionCount'];
export type ConsentBulkRecorded = components['schemas']['ConsentBulkRecorded'];
export type ConsentBulkSkip = components['schemas']['ConsentBulkSkipped']['reason'];
export type PupilConsent = components['schemas']['PupilConsent'];
export type ConsentRecordView = components['schemas']['ConsentRecordView'];
export type ConsentPurposeState = components['schemas']['ConsentPurposeState'];
export type ConsentRecorded = components['schemas']['ConsentRecorded'];
export type ConsentPurpose = ConsentRegisterPage['purpose'];
export type ConsentMethod = ConsentRecordView['method'];

export const PURPOSES: readonly ConsentPurpose[] = [
  'school_administration',
  'ai_answer_sheet_reading',
  'classroom_recording',
  'photo_publication',
  'ai_performance_analysis',
];
export const METHODS: readonly ConsentMethod[] = [
  'signed_form',
  'digital_signature',
  'otp',
  'email',
  'in_person',
  'phone',
  'other',
];

export interface GrantDraft {
  purpose: ConsentPurpose;
  method: ConsentMethod;
  idempotencyKey: string;
  evidenceRef: string;
  noticeVersion: string;
  /** ISO instant. */
  decidedAt: string;
  givenByName: string;
  relationship: string;
  note?: string;
}

export interface WithdrawalDraft {
  purpose: ConsentPurpose;
  method: ConsentMethod;
  idempotencyKey: string;
  evidenceRef?: string;
  givenByName: string;
  relationship: string;
  note?: string;
}

/** The register's filters: `missing` is none and withdrawn together, `all` sends no state. */
export type RegisterState = 'missing' | 'granted' | 'withdrawn' | 'none' | 'all';
export const REGISTER_STATES: readonly RegisterState[] = ['missing', 'granted', 'withdrawn', 'none', 'all'];

export interface RegisterQuery {
  purpose: ConsentPurpose;
  state: RegisterState;
  q: string;
  sectionId: string;
  page: number;
  pageSize: number;
}

/** One set of evidence for many pupils; each record names the pupil's guardian on file (S4-API-91). */
export interface BulkGrantDraft {
  purpose: ConsentPurpose;
  studentIds: string[];
  method: ConsentMethod;
  idempotencyKey: string;
  evidenceRef: string;
  noticeVersion: string;
  /** ISO instant. */
  decidedAt: string;
  note?: string;
}

export interface ConsentSource {
  register(query: RegisterQuery): Promise<ConsentRegisterPage>;
  pupil(studentId: string): Promise<PupilConsent>;
  grant(studentId: string, draft: GrantDraft): Promise<ConsentRecorded>;
  withdraw(studentId: string, draft: WithdrawalDraft): Promise<ConsentRecorded>;
  bulkGrant(draft: BulkGrantDraft): Promise<ConsentBulkRecorded>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 409 a later record; 422 a date or guardian refused. */
export class ConsentError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The consent API returned ${status}`);
    this.name = 'ConsentError';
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
    throw new ConsentError(0);
  }
}

export function apiConsentSource(client: ApiClient): ConsentSource {
  return {
    async register({ purpose, state, q, sectionId, page, pageSize }) {
      const query = {
        purpose,
        page,
        pageSize,
        ...(state !== 'all' ? { state } : {}),
        ...(q.trim() ? { q: q.trim() } : {}),
        ...(sectionId ? { sectionId } : {}),
      };
      const { data, response } = await reach(() => client.GET('/v1/consent/register', { params: { query } }));
      if (!response.ok || !data) throw new ConsentError(response.status);
      return data;
    },
    async pupil(studentId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/consent/pupils/{studentId}', { params: { path: { studentId } } }),
      );
      if (!response.ok || !data) throw new ConsentError(response.status);
      return data;
    },
    async grant(studentId, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/consent/pupils/{studentId}/grants', { params: { path: { studentId } }, body: draft }),
      );
      if (!response.ok || !data) throw new ConsentError(response.status, said(error));
      return data;
    },
    async withdraw(studentId, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/consent/pupils/{studentId}/withdrawals', { params: { path: { studentId } }, body: draft }),
      );
      if (!response.ok || !data) throw new ConsentError(response.status, said(error));
      return data;
    },
    async bulkGrant(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/consent/bulk-grants', { body: draft }));
      if (!response.ok || !data) throw new ConsentError(response.status, said(error));
      return data;
    },
  };
}
