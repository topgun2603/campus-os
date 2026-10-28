import type { ApiClient, components } from '@ai-school/api-client';
import type { AcademicYearView, ExamDetail, ExamSummary, MarkSheet, PaperDetail } from '../exams/exams.source.js';

/**
 * Answer-sheet scans and the review queue, from S4-AI-05's routes (S4-WEB-18).
 *
 * Every call here is a person's. The model's read arrives as an `ocr` proposal;
 * the only way a mark leaves it is `confirm`, which a named teacher presses with
 * a correction for every question the read flagged. Reject needs a reason.
 */
export type AnswerSheetScan = components['schemas']['AnswerSheetScan'];
export type AnswerSheetRead = components['schemas']['AnswerSheetRead'];
export type AnswerSheetQuestion = components['schemas']['AnswerSheetQuestion'];
export type AnswerSheetRegion = components['schemas']['AnswerSheetRegion'];
export type AnswerSheetQueue = components['schemas']['AnswerSheetQueue'];
export type AnswerSheetReadResult = components['schemas']['AnswerSheetReadResult'];
export type AnswerSheetSkipped = components['schemas']['AnswerSheetSkipped'];
export type MarkRow = MarkSheet['rows'][number];

export interface Correction {
  question: string;
  marks: number;
}

export interface Confirmation {
  corrections: Correction[];
  /** The questions' total as confirmed. Required by the API when the sheet's own total disagreed. */
  total: number;
}

/** The scan as the browser can draw it: an object URL, since the API wants a bearer token. */
export interface ScanImage {
  url: string;
  contentType: string;
}

export interface SheetsSource {
  exams(): Promise<ExamSummary[]>;
  exam(id: string): Promise<ExamDetail>;
  /** One paper, to find the exam a link names it under. */
  paper(id: string): Promise<PaperDetail>;
  /** Class and section names, to name a pupil's section. */
  academic(): Promise<AcademicYearView>;
  /** The pupils on a paper's mark sheet: who can have a scan. */
  roster(paperId: string): Promise<MarkRow[]>;

  upload(paperId: string, studentId: string, file: File): Promise<AnswerSheetScan>;
  /** Read the newest scan of every pupil with no read yet (or the scans named). */
  read(paperId: string, scanIds?: string[]): Promise<AnswerSheetReadResult>;
  queue(paperId: string): Promise<AnswerSheetQueue>;
  image(scanId: string): Promise<ScanImage>;

  confirm(proposalId: string, confirmation: Confirmation): Promise<void>;
  reject(proposalId: string, reason: string): Promise<void>;
}

/**
 * The status, carried through, with the server's own sentence and its machine
 * code (`consent_missing`, `addon_disabled`, `addon_cap_reached`). Status 0 is a
 * request that never reached the server.
 */
export class SheetsError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
    readonly code: string = '',
  ) {
    super(said || `The answer-sheet API returned ${status}`);
    this.name = 'SheetsError';
  }
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

function codeOf(error: unknown): string {
  const body = error as { code?: unknown; error?: unknown } | undefined;
  return typeof body?.code === 'string' ? body.code : '';
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new SheetsError(0);
  }
}

export function apiSheetsSource(client: ApiClient): SheetsSource {
  return {
    async exams() {
      const { data, response } = await reach(() => client.GET('/v1/exams'));
      if (!response.ok || !data) throw new SheetsError(response.status);
      return data;
    },

    async exam(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/{examId}', { params: { path: { examId: id } } }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status);
      return data;
    },

    async paper(id) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/papers/{paperId}', { params: { path: { paperId: id } } }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status);
      return data;
    },

    async academic() {
      const { data, response } = await reach(() => client.GET('/v1/academic'));
      if (!response.ok || !data) throw new SheetsError(response.status);
      return data;
    },

    async roster(paperId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/papers/{paperId}/marks', { params: { path: { paperId } } }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status);
      return data.rows;
    },

    async upload(paperId, studentId, file) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/scans', {
          params: { path: { paperId } },
          // The contract describes the file as a string; the wire is multipart.
          body: { studentId, file: file as unknown as string },
          bodySerializer: () => {
            const form = new FormData();
            form.append('studentId', studentId);
            form.append('file', file, file.name);
            return form;
          },
        }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status, said(error), codeOf(error));
      return data;
    },

    async read(paperId, scanIds) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/papers/{paperId}/scans/read', {
          params: { path: { paperId } },
          body: scanIds && scanIds.length > 0 ? { scanIds } : {},
        }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status, said(error), codeOf(error));
      return data;
    },

    async queue(paperId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/papers/{paperId}/scans/review', { params: { path: { paperId } } }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status);
      return data;
    },

    async image(scanId) {
      const { data, response } = await reach(() =>
        client.GET('/v1/exams/scans/{scanId}/image', {
          params: { path: { scanId } },
          parseAs: 'blob',
        }),
      );
      if (!response.ok || !data) throw new SheetsError(response.status);
      const blob = data;
      return { url: URL.createObjectURL(blob), contentType: blob.type };
    },

    async confirm(proposalId, { corrections, total }) {
      const { error, response } = await reach(() =>
        client.PATCH('/v1/ai/proposals/{id}/confirm', {
          params: { path: { id: proposalId } },
          body: { corrections, total },
        }),
      );
      if (!response.ok) throw new SheetsError(response.status, said(error), codeOf(error));
    },

    async reject(proposalId, reason) {
      const { error, response } = await reach(() =>
        client.PATCH('/v1/ai/proposals/{id}/reject', { params: { path: { id: proposalId } }, body: { reason } }),
      );
      if (!response.ok) throw new SheetsError(response.status, said(error), codeOf(error));
    },
  };
}
