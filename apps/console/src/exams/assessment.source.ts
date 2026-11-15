import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Where assessment schemes come from (S4-WEB-104, on S4-API-107).
 *
 * Every call is a person's. A refusal's own sentence travels in `said`, so the
 * dialogs show the API's words rather than a guess at them.
 */
export type AssessmentSchemeView = components['schemas']['AssessmentSchemeView'];
export type AssessmentComponentView = components['schemas']['AssessmentComponentView'];
export type AssessmentComponentInput = components['schemas']['AssessmentComponentInput'];
export type AssessmentPreset = components['schemas']['AssessmentPreset'];
export type AcademicTerm = components['schemas']['AcademicTerm'];
export type SaveScheme = components['schemas']['SaveAssessmentScheme'];

export interface AssessmentClass {
  id: string;
  name: string;
  ordinal: number;
  branchId: string;
  sections: { id: string; name: string }[];
}

export interface AssessmentSubject {
  id: string;
  name: string;
  classIds: string[];
}

/** What both assessment screens need of the academic view. */
export interface AssessmentStructure {
  academicYear: string;
  years: string[];
  terms: AcademicTerm[];
  classes: AssessmentClass[];
  subjects: AssessmentSubject[];
}

export class AssessmentError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The assessment API returned ${status}`);
    this.name = 'AssessmentError';
  }
}

export interface AssessmentSource {
  structure(academicYear?: string, branchId?: string): Promise<AssessmentStructure>;
  schemes(query: { classId?: string; termId?: string }): Promise<AssessmentSchemeView[]>;
  presets(): Promise<AssessmentPreset[]>;
  save(body: SaveScheme): Promise<AssessmentSchemeView>;
  copy(schemeId: string, classIds: string[]): Promise<AssessmentSchemeView[]>;
  remove(schemeId: string): Promise<void>;
}

export function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

export async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new AssessmentError(0);
  }
}

/** The academic view, shaped for the two assessment screens. Shared by both sources. */
export async function readStructure(
  client: ApiClient,
  academicYear?: string,
  branchId?: string,
): Promise<AssessmentStructure> {
  const { data, error, response } = await reach(() =>
    client.GET('/v1/academic', {
      params: { query: { ...(academicYear ? { academicYear } : {}), ...(branchId ? { branchId } : {}) } },
    }),
  );
  if (!response.ok || !data) throw new AssessmentError(response.status, said(error));
  return {
    academicYear: data.academicYear,
    years: data.years,
    terms: data.terms,
    classes: data.classes
      .filter((c) => c.active)
      .map((c) => ({
        id: c.id,
        name: c.name,
        ordinal: c.ordinal,
        branchId: c.branchId,
        sections: c.sections.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
      })),
    subjects: data.subjects.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, classIds: s.classIds })),
  };
}

export function apiAssessmentSource(client: ApiClient): AssessmentSource {
  return {
    structure: (academicYear, branchId) => readStructure(client, academicYear, branchId),
    async schemes({ classId, termId }) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/assessment-schemes', {
          params: { query: { ...(classId ? { classId } : {}), ...(termId ? { termId } : {}) } },
        }),
      );
      if (!response.ok || !data) throw new AssessmentError(response.status, said(error));
      return data;
    },
    async presets() {
      const { data, error, response } = await reach(() => client.GET('/v1/assessment-schemes/presets'));
      if (!response.ok || !data) throw new AssessmentError(response.status, said(error));
      return data;
    },
    async save(body) {
      const { data, error, response } = await reach(() => client.PUT('/v1/assessment-schemes', { body }));
      if (!response.ok || !data) throw new AssessmentError(response.status, said(error));
      return data;
    },
    async copy(schemeId, classIds) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/assessment-schemes/{schemeId}/copy', { params: { path: { schemeId } }, body: { classIds } }),
      );
      if (!response.ok || !data) throw new AssessmentError(response.status, said(error));
      return data;
    },
    async remove(schemeId) {
      const { error, response } = await reach(() =>
        client.DELETE('/v1/assessment-schemes/{schemeId}', { params: { path: { schemeId } } }),
      );
      if (!response.ok) throw new AssessmentError(response.status, said(error));
    },
  };
}
