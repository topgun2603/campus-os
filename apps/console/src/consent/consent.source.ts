import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Parental consent evidence, from `/v1/consent` (S4-API-06; the screen is
 * S4-WEB-11, ADR-0018).
 *
 * The school is the data fiduciary and collects consent; the platform records
 * the evidence the school supplies. So this file only says what to ask for. It
 * never decides whether a date is acceptable: the API refuses a future date
 * (422) or one before a record already on file (409), and says why in its own
 * words, which `ConsentError.said` carries to the screen.
 */
export type ConsentGapPage = components['schemas']['ConsentGapPage'];
export type ConsentGap = components['schemas']['ConsentGap'];
export type PupilConsent = components['schemas']['PupilConsent'];
export type ConsentRecordView = components['schemas']['ConsentRecordView'];
export type ConsentPurposeState = components['schemas']['ConsentPurposeState'];
export type ConsentRecorded = components['schemas']['ConsentRecorded'];
export type ConsentPurpose = ConsentGapPage['purpose'];
export type ConsentMethod = ConsentRecordView['method'];

export const PURPOSES: readonly ConsentPurpose[] = [
  'school_administration',
  'ai_answer_sheet_reading',
  'classroom_recording',
  'photo_publication',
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

export interface ConsentSource {
  gaps(purpose: ConsentPurpose): Promise<ConsentGapPage>;
  pupil(studentId: string): Promise<PupilConsent>;
  grant(studentId: string, draft: GrantDraft): Promise<ConsentRecorded>;
  withdraw(studentId: string, draft: WithdrawalDraft): Promise<ConsentRecorded>;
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
    async gaps(purpose) {
      const { data, response } = await reach(() =>
        client.GET('/v1/consent/gaps', { params: { query: { purpose, pageSize: 200 } } }),
      );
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
  };
}
