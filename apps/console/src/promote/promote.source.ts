import type { ApiClient, components } from '@ai-school/api-client';

/**
 * Moving a whole class into next year, from `/v1/promotions` (S4-WEB-46).
 *
 * Everything but the move itself is a read. The preview hands back a
 * fingerprint of who it found, and the move returns it, so the people moved are
 * the people somebody looked at.
 */
export type PromotionBoard = components['schemas']['PromotionBoard'];
export type PromotionClass = components['schemas']['PromotionClass'];
export type PromotionSection = components['schemas']['PromotionSection'];
export type PromotionChildrenPage = components['schemas']['PromotionChildrenPage'];
export type PromotionChild = components['schemas']['PromotionChild'];
export type PromotionPreview = components['schemas']['PromotionPreview'];
export type PromotionPreviewChild = components['schemas']['PromotionPreviewChild'];
export type PromotionPlan = components['schemas']['PromotionPlanBody'];
export type PromotionResult = components['schemas']['PromotionResult'];
export type HoldReason = components['schemas']['HeldChild']['reason'];

export interface ChildrenQuery {
  q?: string | undefined;
  sectionId?: string | undefined;
  owing?: boolean | undefined;
  page: number;
  pageSize: number;
}

export interface PromoteSource {
  board(year: string | null): Promise<PromotionBoard>;
  children(classId: string, query: ChildrenQuery): Promise<PromotionChildrenPage>;
  preview(plan: PromotionPlan): Promise<PromotionPreview>;
  move(plan: PromotionPlan, fingerprint: string): Promise<PromotionResult>;
}

/** 0 never reached the server; 403 no write access; 409 the class changed; 422 the plan cannot be done. */
export class PromoteError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The promotions API returned ${status}`);
    this.name = 'PromoteError';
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
    throw new PromoteError(0);
  }
}

export function apiPromoteSource(client: ApiClient): PromoteSource {
  return {
    async board(year) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/promotions', { params: { query: year ? { year } : {} } }),
      );
      if (!response.ok || !data) throw new PromoteError(response.status, said(error));
      return data;
    },
    async children(classId, query) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/promotions/classes/{classId}/children', {
          params: {
            path: { classId },
            query: {
              page: query.page,
              pageSize: query.pageSize,
              ...(query.q ? { q: query.q } : {}),
              ...(query.sectionId ? { sectionId: query.sectionId } : {}),
              ...(query.owing ? { owing: true } : {}),
            },
          },
        }),
      );
      if (!response.ok || !data) throw new PromoteError(response.status, said(error));
      return data;
    },
    async preview(plan) {
      const { data, error, response } = await reach(() => client.POST('/v1/promotions/preview', { body: plan }));
      if (!response.ok || !data) throw new PromoteError(response.status, said(error));
      return data;
    },
    async move(plan, fingerprint) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/promotions', { body: { ...plan, fingerprint } }),
      );
      if (!response.ok || !data) throw new PromoteError(response.status, said(error));
      return data;
    },
  };
}

/**
 * Where each section most likely goes: the school's next class up on the same
 * campus, the section of the same name. Only a suggestion, drawn in the picker
 * for a person to change; a section with no namesake is left for them to choose.
 */
export function suggestMappings(from: PromotionClass, nextClasses: readonly PromotionClass[]): Record<string, string> {
  const up = nextClasses
    .filter((c) => c.branchId === from.branchId && c.ordinal > from.ordinal)
    .sort((a, b) => a.ordinal - b.ordinal)[0];
  const out: Record<string, string> = {};
  if (!up) return out;
  for (const section of from.sections) {
    const same = up.sections.find((s) => s.name.trim().toLowerCase() === section.name.trim().toLowerCase());
    if (same) out[section.id] = same.id;
  }
  return out;
}

/** Next year's sections a child of this class could go to: on its campus. */
export function targetsFor(from: PromotionClass, nextClasses: readonly PromotionClass[]): PromotionSection[] {
  return nextClasses.filter((c) => c.branchId === from.branchId).flatMap((c) => c.sections);
}

/** The request, from what is on the screen: only sections somebody mapped. */
export function planFrom(classId: string, mappings: Record<string, string>, holds: ReadonlyMap<string, HoldReason>): PromotionPlan {
  return {
    classId,
    mappings: Object.entries(mappings)
      .filter(([, to]) => to)
      .map(([fromSectionId, toSectionId]) => ({ fromSectionId, toSectionId })),
    holdBack: [...holds].map(([studentId, reason]) => ({ studentId, reason })),
  };
}
