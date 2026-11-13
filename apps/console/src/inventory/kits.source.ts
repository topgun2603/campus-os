import type { ApiClient, components } from '@campus-os/api-client';
import { InventoryError } from './inventory.source.js';

/**
 * Kits, from `/v1/inventory/kits` (S4-API-85; the console tab is S4-WEB-80).
 *
 * A kit is what a class, one section of it, or a staff designation is given in
 * an academic year - several per class, each with a name and optionally a term
 * (META-114). It is a definition: it moves no stock and makes no fee. A charged
 * line carries the school's own price in whole paise.
 *
 * The class list and the staff designations come from the school's own
 * screens, which are gated on other modules (`student_records`,
 * `staff_hr_payroll`). A storekeeper with inventory alone is refused them, so
 * both are optional here: the tab says so and still works with what it has.
 */
export type KitView = components['schemas']['KitView'];
export type KitLineView = components['schemas']['KitLineView'];
export type KitLineInput = components['schemas']['KitLineInput'];
export type KitKind = KitView['forKind'];

export interface KitSection {
  id: string;
  name: string;
}

export interface KitClass {
  id: string;
  name: string;
  branchId: string;
  /** The school's own order of its standards. */
  ordinal: number;
  sections: KitSection[];
}

/** The classes of a year, for the New kit and Copy dialogs. */
export interface KitStructure {
  academicYear: string;
  years: string[];
  classes: KitClass[];
}

export interface KitDraft {
  branchId: string;
  name: string;
  academicYear: string;
  forKind: KitKind;
  classId?: string;
  sectionId?: string;
  designation?: string;
  termId?: string;
  note?: string;
}

export interface KitPatch {
  name?: string;
  termId?: string | null;
  note?: string | null;
  active?: boolean;
}

export interface KitCopy {
  academicYear: string;
  classId?: string;
  name?: string;
}

export interface KitSource {
  /** Every kit of a year, switched-off ones included so they can be switched back on. */
  list(academicYear: string, branchId?: string): Promise<KitView[]>;
  create(draft: KitDraft): Promise<KitView>;
  update(id: string, patch: KitPatch): Promise<KitView>;
  setLines(id: string, lines: KitLineInput[]): Promise<KitView>;
  copy(id: string, body: KitCopy): Promise<KitView>;
  /** The classes and sections of a year. 403 when the person may not read the school's structure. */
  structure(academicYear: string, branchId?: string): Promise<KitStructure>;
  /** The school's staff designations. 403 without the staff register. */
  designations(): Promise<string[]>;
}

export function said(error: unknown): string {
  const body = error as { message?: string | string[] } | undefined;
  return Array.isArray(body?.message) ? body.message.join('. ') : (body?.message ?? '');
}

export async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch {
    throw new InventoryError(0);
  }
}

/** Left out rather than sent as undefined: the API's validators treat a present key as a value. */
export function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function apiKitSource(client: ApiClient): KitSource {
  return {
    async list(academicYear, branchId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/inventory/kits', {
          params: { query: { academicYear, includeInactive: true, ...(branchId ? { branchId } : {}) } },
        }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data.items;
    },
    async create(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/inventory/kits', { body: defined(draft) }));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async update(id, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/inventory/kits/{kitId}', { params: { path: { kitId: id } }, body: defined(patch) }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async setLines(id, lines) {
      const { data, error, response } = await reach(() =>
        client.PUT('/v1/inventory/kits/{kitId}/lines', { params: { path: { kitId: id } }, body: { lines } }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async copy(id, body) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/inventory/kits/{kitId}/copy', { params: { path: { kitId: id } }, body: defined(body) }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async structure(academicYear, branchId) {
      const { data, error, response } = await reach(() =>
        client.GET('/v1/academic', { params: { query: { academicYear, ...(branchId ? { branchId } : {}) } } }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return {
        academicYear: data.academicYear,
        years: data.years,
        classes: data.classes
          .filter((c) => c.active)
          .map((c) => ({
            id: c.id,
            name: c.name,
            branchId: c.branchId,
            ordinal: c.ordinal,
            sections: c.sections.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name })),
          })),
      };
    },
    async designations() {
      const { data, error, response } = await reach(() => client.GET('/v1/staff/form-options', {}));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data.designations.map((d) => d.label);
    },
  };
}
