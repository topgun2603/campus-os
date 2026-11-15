import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where the exam planner comes from (S4-API-105 and the terms of S4-API-90).
 *
 * Every call is a person's. A refusal's own sentence travels in `said`, so the
 * dialogs can show the API's words rather than a guess at them.
 */
export type ExamPlanView = components['schemas']['ExamPlanView'];
export type ExamPlanClass = components['schemas']['ExamPlanClass'];
export type DateSheet = components['schemas']['DateSheet'];
export type DateSheetRow = components['schemas']['DateSheetRow'];
export type DateSheetChange = components['schemas']['DateSheetChange'];
export type NewExamPlan = components['schemas']['CreateExamPlan'];
export type NewTerm = components['schemas']['CreateTerm'];
export type AcademicTerm = components['schemas']['AcademicTerm'];
export type ExamKind = ExamPlanView['kind'];

export interface PlannerClass {
  id: string;
  name: string;
  ordinal: number;
  branchId: string;
}

/** What the planner needs of the academic view: the year's terms and the classes it can plan for. */
export interface PlannerStructure {
  academicYear: string;
  years: string[];
  terms: AcademicTerm[];
  classes: PlannerClass[];
}

export class PlannerError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The exam planner API returned ${status}`);
    this.name = 'PlannerError';
  }
}

export interface PlannerSource {
  structure(academicYear?: string, branchId?: string): Promise<PlannerStructure>;
  plans(query: { academicYear: string; termId?: string; branchId?: string }): Promise<ExamPlanView[]>;
  createPlan(body: NewExamPlan): Promise<ExamPlanView>;
  dateSheet(examId: string): Promise<DateSheet>;
  saveDateSheet(examId: string, rows: DateSheetChange[]): Promise<DateSheet>;
  publishDateSheet(examId: string): Promise<DateSheet>;
  addTerm(body: NewTerm): Promise<void>;
}

function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new PlannerError(0);
  }
}

export function apiPlannerSource(client: ApiClient): PlannerSource {
  return {
    async structure(academicYear, branchId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/academic', {
          params: { query: { ...(academicYear ? { academicYear } : {}), ...(branchId ? { branchId } : {}) } },
        }),
      );
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
      return {
        academicYear: data.academicYear,
        years: data.years,
        terms: data.terms,
        classes: data.classes
          .filter((c) => c.active)
          .map((c) => ({ id: c.id, name: c.name, ordinal: c.ordinal, branchId: c.branchId })),
      };
    },
    async plans({ academicYear, termId, branchId }) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/exam-plans', {
          params: { query: { academicYear, ...(termId ? { termId } : {}), ...(branchId ? { branchId } : {}) } },
        }),
      );
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
      return data;
    },
    async createPlan(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/exam-plans', { body }));
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
      return data;
    },
    async dateSheet(examId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/exams/{examId}/date-sheet', { params: { path: { examId } } }),
      );
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
      return data;
    },
    async saveDateSheet(examId, rows) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/exams/{examId}/date-sheet', { params: { path: { examId } }, body: { rows } }),
      );
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
      return data;
    },
    async publishDateSheet(examId) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/exams/{examId}/date-sheet/publish', { params: { path: { examId } } }),
      );
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
      return data;
    },
    async addTerm(body) {
      const { data, error, response } = await reach(() => client.POST('/v1/academic/terms', { body }));
      if (!response.ok || !data) throw new PlannerError(response.status, said(error));
    },
  };
}
