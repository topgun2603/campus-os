import type { ApiClient, components } from '@campus-os/api-client';

/**
 * Inventory, from `/v1/inventory` (S4-API-46; the screen is S4-WEB-36).
 *
 * Money is whole paise, an integer, and only ever the price the school paid on a
 * receipt: lost and damaged are written off from stock and never charged to
 * anyone, so nothing here makes a fee or a bill.
 *
 * `error` is read for the API's own sentence on a 400, 403, 404 or 409 -
 * "Only 3 Notebook left on this campus." is the API's to say, not ours.
 */
export type InventorySummary = components['schemas']['InventorySummary'];
export type SummaryFigures = components['schemas']['SummaryFigures'];
export type ItemView = components['schemas']['ItemView'];
export type IssueView = components['schemas']['IssueView'];
export type MovementView = components['schemas']['MovementView'];
export type MovementPage = components['schemas']['MovementPage'];
export type ReorderRow = components['schemas']['ReorderRow'];
export type SupplierView = components['schemas']['SupplierView'];
export type ItemKind = ItemView['kind'];
export type MovementKind = MovementView['kind'];
export type IssueFilter = 'held' | 'overdue' | 'all';

/** A pupil to issue to, found by name or admission number. */
export interface Pupil {
  id: string;
  name: string;
  admissionNo: string;
  label: string;
}

/** A member of staff to issue to, found by name or employee number. */
export interface StaffPerson {
  id: string;
  name: string;
  employeeNo: string;
  /** The campus they work at. */
  label: string;
}

/** Who has the stock: the API takes exactly one of a studentId, a staffId or a room. */
export type HolderRef = { kind: 'student' | 'staff'; id: string } | { kind: 'room'; room: string };

export interface ItemDraft {
  branchId: string;
  name: string;
  category?: string;
  unit: string;
  kind: ItemKind;
  reorderLevel: number;
}

export interface ItemPatch {
  name?: string;
  category?: string;
  unit?: string;
  reorderLevel?: number;
  active?: boolean;
}

export interface ReceiptDraft {
  itemId: string;
  qty: number;
  supplierId?: string;
  billRef?: string;
  unitCostPaise?: number;
  receivedOn?: string;
  idempotencyKey: string;
}

export interface IssueDraft {
  itemId: string;
  qty: number;
  holder: HolderRef;
  dueOn?: string;
  note?: string;
  /** One per opening of the dialog, so a double click is the same hand-over and not two. */
  idempotencyKey: string;
}

export interface ReturnDraft {
  returned: number;
  lost: number;
  damaged: number;
  reason?: string;
  idempotencyKey: string;
}

export interface SupplierDraft {
  branchId: string;
  name: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  notes?: string;
}

export interface SupplierPatch {
  name?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  notes?: string;
  active?: boolean;
}

export interface InventorySnapshot {
  summary: SummaryFigures;
  /** The academic year the written-off figure counts, as the API names it. */
  academicYear: string;
  items: ItemView[];
  issues: IssueView[];
  reorder: ReorderRow[];
  suppliers: SupplierView[];
}

export interface MovementQuery {
  branchId?: string;
  cursor?: string;
  limit: number;
}

export interface InventorySource {
  /** Everything the screen shows at once, for one campus or every campus the person reaches. */
  read(branchId?: string): Promise<InventorySnapshot>;
  issues(filter: IssueFilter, branchId?: string): Promise<IssueView[]>;
  movements(query: MovementQuery): Promise<MovementPage>;
  pupils(q: string): Promise<Pupil[]>;
  staff(q: string): Promise<StaffPerson[]>;
  addItem(draft: ItemDraft): Promise<ItemView>;
  changeItem(id: string, patch: ItemPatch): Promise<ItemView>;
  receive(draft: ReceiptDraft): Promise<MovementView>;
  issue(draft: IssueDraft): Promise<IssueView>;
  returnIssue(id: string, draft: ReturnDraft): Promise<IssueView>;
  writeOff(draft: { itemId: string; qty: number; reason: string }): Promise<MovementView>;
  correct(draft: { itemId: string; countedQty: number; reason: string }): Promise<MovementView>;
  addSupplier(draft: SupplierDraft): Promise<SupplierView>;
  changeSupplier(id: string, patch: SupplierPatch): Promise<SupplierView>;
}

/** 0 is "never reached the server"; 403 no grant or no reach; 409 the stock is not what was thought. */
export class InventoryError extends Error {
  constructor(
    readonly status: number,
    readonly said: string = '',
  ) {
    super(said || `The inventory API returned ${status}`);
    this.name = 'InventoryError';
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
    throw new InventoryError(0);
  }
}

/** Left out rather than sent as undefined: the API's validators treat a present key as a value. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function apiInventorySource(client: ApiClient): InventorySource {
  const campus = (branchId?: string) => (branchId ? { branchId } : {});
  const issues = async (filter: IssueFilter, branchId?: string): Promise<IssueView[]> => {
    const { data, response } = await reach(() =>
      client.GET('/v1/inventory/issues', {
        params: {
          query: {
            ...campus(branchId),
            ...(filter === 'all' ? {} : { state: 'held' as const }),
            ...(filter === 'overdue' ? { overdue: true } : {}),
            limit: 200,
          },
        },
      }),
    );
    if (!response.ok || !data) throw new InventoryError(response.status);
    return data.items;
  };
  return {
    issues,
    async read(branchId) {
      const [summary, items, held, reorder, suppliers] = await Promise.all([
        reach(() => client.GET('/v1/inventory/summary', { params: { query: campus(branchId) } })),
        reach(() => client.GET('/v1/inventory/items', { params: { query: campus(branchId) } })),
        issues('held', branchId),
        reach(() => client.GET('/v1/inventory/reorder', { params: { query: campus(branchId) } })),
        reach(() =>
          client.GET('/v1/inventory/suppliers', { params: { query: { ...campus(branchId), includeInactive: true } } }),
        ),
      ]);
      for (const part of [summary, items, reorder, suppliers]) {
        if (!part.response.ok) throw new InventoryError(part.response.status);
      }
      if (!summary.data || !items.data || !reorder.data || !suppliers.data) {
        throw new InventoryError(summary.response.status);
      }
      return {
        summary: summary.data.total,
        academicYear: summary.data.academicYear,
        items: items.data.items,
        issues: held,
        reorder: reorder.data.items,
        suppliers: suppliers.data.items,
      };
    },
    async movements({ branchId, cursor, limit }) {
      const { data, response } = await reach(() =>
        client.GET('/v1/inventory/movements', {
          params: { query: { ...campus(branchId), ...(cursor ? { cursor } : {}), limit } },
        }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status);
      return data;
    },
    async pupils(q) {
      const { data, response } = await reach(() =>
        client.GET('/v1/students', { params: { query: { q, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status);
      return data.items.map((s) => ({
        id: s.id,
        name: s.fullName,
        admissionNo: s.admissionNo,
        label: [s.className, s.sectionName].filter(Boolean).join(' '),
      }));
    },
    async staff(q) {
      // The library's staff search: it needs no access to the HR register, which a
      // storekeeper does not hold. It is gated on library W, so a person with
      // inventory alone is told so and can still issue to a room or a pupil.
      const { data, response } = await reach(() =>
        client.GET('/v1/library/borrowers/staff', { params: { query: { query: q, pageSize: 6 } } }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status);
      return data.items.map((m) => ({
        id: m.id,
        name: m.displayName,
        employeeNo: m.staffCode,
        label: m.branchName,
      }));
    },
    async addItem(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/inventory/items', { body: defined(draft) }));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async changeItem(id, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/inventory/items/{itemId}', { params: { path: { itemId: id } }, body: defined(patch) }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async receive(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/inventory/receipts', { body: defined(draft) }));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async issue({ holder, ...draft }) {
      const who =
        holder.kind === 'room' ? { room: holder.room } : holder.kind === 'staff' ? { staffId: holder.id } : { studentId: holder.id };
      const { data, error, response } = await reach(() =>
        client.POST('/v1/inventory/issues', { body: defined({ ...draft, ...who }) }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async returnIssue(id, draft) {
      const { data, error, response } = await reach(() =>
        client.POST('/v1/inventory/issues/{issueId}/return', { params: { path: { issueId: id } }, body: defined(draft) }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async writeOff(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/inventory/write-offs', { body: draft }));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async correct(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/inventory/corrections', { body: draft }));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async addSupplier(draft) {
      const { data, error, response } = await reach(() => client.POST('/v1/inventory/suppliers', { body: defined(draft) }));
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
    async changeSupplier(id, patch) {
      const { data, error, response } = await reach(() =>
        client.PATCH('/v1/inventory/suppliers/{supplierId}', {
          params: { path: { supplierId: id } },
          body: defined(patch),
        }),
      );
      if (!response.ok || !data) throw new InventoryError(response.status, said(error));
      return data;
    },
  };
}
