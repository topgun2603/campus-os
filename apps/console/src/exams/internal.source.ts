import type { ApiClient, components } from '@campus-os/api-client';
import { AssessmentError, readStructure, reach, said } from './assessment.source.js';
import type { AssessmentStructure } from './assessment.source.js';

/**
 * Where the internal assessment sheet comes from (S4-WEB-105, on S4-API-108).
 *
 * The teacher publishes, with no HOD (ADR-0034), so the routes are the sheet's
 * own: read, save, confirm all, publish and recall. A refusal's sentence
 * travels in `said`.
 */
export type InternalSheet = components['schemas']['InternalSheetView'];
export type InternalRow = components['schemas']['InternalRow'];
export type InternalCell = components['schemas']['InternalCell'];
export type InternalComponent = components['schemas']['InternalComponent'];
export type InternalEntry = components['schemas']['InternalEntry'];

/** Which sheet: a section, a subject and a term. */
export interface SheetQuery {
  sectionId: string;
  subjectId: string;
  termId: string;
}

/** The sheet's failures are the assessment source's: a status, and the API's own sentence. */
export { AssessmentError as InternalError };

export interface InternalSource {
  structure(academicYear?: string, branchId?: string): Promise<AssessmentStructure>;
  sheet(query: SheetQuery): Promise<InternalSheet>;
  save(query: SheetQuery, entries: InternalEntry[]): Promise<InternalSheet>;
  confirmAll(query: SheetQuery): Promise<InternalSheet>;
  publish(query: SheetQuery): Promise<InternalSheet>;
  recall(query: SheetQuery, reason: string): Promise<InternalSheet>;
}

export function apiInternalSource(client: ApiClient): InternalSource {
  const take = async (call: () => Promise<{ data?: InternalSheet | undefined; error?: unknown; response: Response }>) => {
    const { data, error, response } = await reach(call);
    if (!response.ok || !data) throw new AssessmentError(response.status, said(error));
    return data;
  };
  return {
    structure: (academicYear, branchId) => readStructure(client, academicYear, branchId),
    sheet: (query) => take(() => client.GET('/v1/internal-assessment', { params: { query } })),
    save: (query, entries) => take(() => client.PUT('/v1/internal-assessment', { body: { ...query, entries } })),
    confirmAll: (query) => take(() => client.POST('/v1/internal-assessment/confirm-all', { body: query })),
    publish: (query) => take(() => client.POST('/v1/internal-assessment/publish', { body: query })),
    recall: (query, reason) => take(() => client.POST('/v1/internal-assessment/recall', { body: { ...query, reason } })),
  };
}
