import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { currentContext } from '../database/tenant-context';
import { ScopeService } from '../authz/scope.service';
import { schoolDay } from '../dash/dash.service';
import { academicYearOf } from '../platform/rollover';
import type {
  CampusSummary,
  CorrectStock,
  CreateItem,
  CreateSupplier,
  HolderView,
  HoldingsQuery,
  HoldingsView,
  InventoryCampusQuery,
  InventorySummary,
  IssueList,
  IssueListQuery,
  IssueState,
  IssueStock,
  IssueView,
  ItemKind,
  ItemList,
  ItemListQuery,
  ItemView,
  MovementKind,
  MovementListQuery,
  MovementPage,
  MovementView,
  ReceiveStock,
  ReorderList,
  ReturnIssue,
  SummaryFigures,
  SupplierList,
  SupplierListQuery,
  SupplierView,
  UpdateItem,
  UpdateSupplier,
  WriteOff,
} from './inventory.dto';

const NOT_AT_CAMPUS = 'Not permitted at this campus.';
const DEFAULT_MOVEMENTS = 50;
const DEFAULT_ISSUES = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GSTIN = /^[0-9]{2}[A-Z0-9]{10}[0-9A-Z]{3}$/;

export interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

/** Who is acting, for a caller that already holds a transaction of its own. */
export interface IssueWithin {
  readonly client: PoolClient;
  readonly audit: AuditRecorder;
}

/** An answer, and whether it is an earlier one handed back for a retried key. */
export interface Outcome<T> {
  readonly value: T;
  readonly replayed: boolean;
}

interface ItemRow {
  id: string;
  branch_id: string;
  name: string;
  category: string | null;
  unit: string;
  kind: ItemKind;
  reorder_level: number;
  on_hand: number;
  issued_out: number;
  active: boolean;
}

interface SupplierRow {
  id: string;
  branch_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  notes: string | null;
  active: boolean;
}

interface MovementRow {
  id: string;
  branch_id: string;
  item_id: string;
  item_name: string;
  kind: MovementKind;
  qty: number;
  supplier_id: string | null;
  supplier_name: string | null;
  bill_ref: string | null;
  unit_cost_paise: number | null;
  issue_id: string | null;
  reason: string | null;
  occurred_on: string;
  actor_label: string;
}

interface IssueRow {
  id: string;
  branch_id: string;
  item_id: string;
  item_name: string;
  kind: ItemKind;
  unit: string;
  qty: number;
  student_id: string | null;
  staff_id: string | null;
  room: string | null;
  holder_name: string | null;
  holder_label: string | null;
  issued_on: string;
  due_on: string | null;
  returned_qty: number;
  lost_qty: number;
  damaged_qty: number;
  state: IssueState;
  closed_on: string | null;
  note: string | null;
  issued_by_label: string;
  idempotency_key: string | null;
}

const ITEM_COLUMNS = `i.id, i.branch_id, i.name, i.category, i.unit, i.kind, i.reorder_level, i.on_hand,
  i.issued_out, i.active`;

const SUPPLIER_COLUMNS = 's.id, s.branch_id, s.name, s.phone, s.email, s.gstin, s.address, s.notes, s.active';

const MOVEMENT_SELECT = `
  SELECT m.id, m.branch_id, m.item_id, i.name AS item_name, m.kind, m.qty, m.supplier_id,
         s.name AS supplier_name, m.bill_ref, m.unit_cost_paise, m.issue_id, m.reason,
         to_char(m.occurred_on, 'YYYY-MM-DD') AS occurred_on, m.actor_label
    FROM inventory_movement m
    JOIN inventory_item i ON i.tenant_id = m.tenant_id AND i.id = m.item_id
    LEFT JOIN inventory_supplier s ON s.tenant_id = m.tenant_id AND s.id = m.supplier_id`;

const ISSUE_SELECT = `
  SELECT n.id, n.branch_id, n.item_id, i.name AS item_name, i.kind, i.unit, n.qty,
         n.student_id, n.staff_id, n.room,
         coalesce(st.full_name, sf.full_name, n.room) AS holder_name,
         CASE WHEN st.id IS NOT NULL THEN nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '')
              ELSE sf.employee_no END AS holder_label,
         to_char(n.issued_on, 'YYYY-MM-DD') AS issued_on,
         to_char(n.due_on, 'YYYY-MM-DD') AS due_on,
         n.returned_qty, n.lost_qty, n.damaged_qty, n.state,
         to_char(n.closed_on, 'YYYY-MM-DD') AS closed_on,
         n.note, n.issued_by_label, n.idempotency_key
    FROM inventory_issue n
    JOIN inventory_item i ON i.tenant_id = n.tenant_id AND i.id = n.item_id
    LEFT JOIN student st ON st.tenant_id = n.tenant_id AND st.id = n.student_id
    LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
    LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
    LEFT JOIN staff sf ON sf.tenant_id = n.tenant_id AND sf.id = n.staff_id`;

/**
 * Inventory (S4-API-46, ADR-0029): the school's stock, what came in, and what
 * it handed to a pupil, a member of staff or a room.
 *
 * **Who does what is a cell and a reach.** The `inventory` module decides the
 * level (R reads, W receives, issues and takes back, A also writes stock off
 * and corrects a count); which campuses is the caller's live grants. Nothing
 * here names a role.
 *
 * **The count cannot go below zero, and two counters cannot spend the same
 * unit.** Every decrement is `UPDATE ... SET on_hand = on_hand - n WHERE
 * on_hand >= n`; the row lock makes the second of two concurrent issues wait,
 * see what is left, and be refused. The CHECK on the column is the floor behind
 * it.
 *
 * **A retry is not a second movement.** Receipts, issues and returns take an
 * idempotency key. The same key with the same body answers with the original
 * (200); with a different body it is a 409.
 *
 * **Lost and damaged are recorded and written off, never charged.** This
 * service writes no fee, invoice or payment row, and no code path from here
 * reaches one (owner, 2026-11-13).
 *
 * Every write is audited in its own transaction, so a failed audit write takes
 * the movement with it.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

  /** Today at the school. A method so a test could stand it on a known day. */
  today(): string {
    return schoolDay(new Date());
  }

  // ------------------------------------------------------------- reach

  private async reachOf(tenantId: string, userId: string): Promise<Reach> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return { everyone: scope.everyone, branchIds: scope.branchIds };
  }

  /** Whether a grant reaches this campus whole. Another school's or a made-up id is refused alike. */
  private async mayWriteAt(tenantId: string, userId: string, branchId: string): Promise<void> {
    const exists = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
      return (rowCount ?? 0) > 0;
    });
    if (!exists) throw new ForbiddenException(NOT_AT_CAMPUS);
    const reach = await this.reachOf(tenantId, userId);
    if (!(reach.everyone || reach.branchIds.includes(branchId))) throw new ForbiddenException(NOT_AT_CAMPUS);
  }

  // ------------------------------------------------------------- items

  async listItems(tenantId: string, userId: string, query: ItemListQuery): Promise<ItemList> {
    const reach = await this.reachOf(tenantId, userId);
    const text = query.query?.trim();
    const like = text ? `%${escapeLike(text)}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ItemRow>(
        `SELECT ${ITEM_COLUMNS} FROM inventory_item i
          WHERE ${CAMPUS('i')}
            AND ($4::boolean OR i.active)
            AND ($5::text IS NULL OR i.name ILIKE $5 OR i.category ILIKE $5)
            AND ($6::text IS NULL OR lower(i.category) = lower($6))
            AND ($7::text IS NULL OR i.kind = $7)
            AND (NOT $8::boolean OR (i.reorder_level > 0 AND i.on_hand <= i.reorder_level))
          ORDER BY lower(i.name), i.id`,
        [
          reach.everyone,
          reach.branchIds,
          query.branchId ?? null,
          query.includeInactive === true,
          like,
          clean(query.category),
          query.kind ?? null,
          query.lowStock === true,
        ],
      );
      return { items: rows.map(itemOf) };
    });
  }

  async createItem(tenantId: string, userId: string, body: CreateItem): Promise<ItemView> {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('An item needs a name.');
    await this.mayWriteAt(tenantId, userId, body.branchId);

    return this.mutateUnique(async (client, audit) => {
      const { rows } = await client.query<ItemRow>(
        `INSERT INTO inventory_item (tenant_id, branch_id, name, category, unit, kind, reorder_level)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, branch_id, name, category, unit, kind, reorder_level, on_hand, issued_out, active`,
        [
          tenantId,
          body.branchId,
          name,
          clean(body.category),
          clean(body.unit) ?? 'piece',
          body.kind,
          body.reorderLevel ?? 0,
        ],
      );
      const item = itemOf(rows[0] as ItemRow);
      audit({
        action: 'inventory.item_added',
        entityType: 'inventory_item',
        entityId: item.id,
        branchId: item.branchId,
        summary: `${item.name} was added to the inventory as a ${item.kind} counted in ${item.unit}`,
        after: { name: item.name, kind: item.kind, unit: item.unit, reorderLevel: item.reorderLevel },
      });
      return item;
    });
  }

  async updateItem(tenantId: string, userId: string, itemId: string, body: UpdateItem): Promise<ItemView> {
    const current = await this.itemById(tenantId, itemId);
    if (!current) throw new NotFoundException('No such item at this school.');
    await this.mayWriteAt(tenantId, userId, current.branchId);

    const next = {
      name: body.name === undefined ? current.name : body.name.trim(),
      category: body.category === undefined ? current.category : clean(body.category),
      unit: body.unit === undefined ? current.unit : body.unit.trim(),
      reorderLevel: body.reorderLevel ?? current.reorderLevel,
      active: body.active ?? current.active,
    };
    if (!next.name) throw new BadRequestException('An item needs a name.');
    if (!next.unit) throw new BadRequestException('An item needs a unit.');
    if (
      next.name === current.name &&
      next.category === current.category &&
      next.unit === current.unit &&
      next.reorderLevel === current.reorderLevel &&
      next.active === current.active
    ) {
      return current; // Saving what is there writes nothing and records nothing.
    }

    return this.mutateUnique(async (client, audit) => {
      const { rows } = await client.query<ItemRow>(
        `UPDATE inventory_item SET name = $2, category = $3, unit = $4, reorder_level = $5, active = $6
          WHERE id = $1
          RETURNING id, branch_id, name, category, unit, kind, reorder_level, on_hand, issued_out, active`,
        [itemId, next.name, next.category, next.unit, next.reorderLevel, next.active],
      );
      const item = itemOf(rows[0] as ItemRow);
      const stateChange =
        next.active === current.active ? '' : next.active ? ' and was brought back into use' : ' and was taken out of use';
      audit({
        action: 'inventory.item_changed',
        entityType: 'inventory_item',
        entityId: item.id,
        branchId: item.branchId,
        summary: `${item.name} was changed${stateChange}`,
        before: pickItem(current),
        after: next,
      });
      return item;
    });
  }

  // --------------------------------------------------------- suppliers

  async listSuppliers(tenantId: string, userId: string, query: SupplierListQuery): Promise<SupplierList> {
    const reach = await this.reachOf(tenantId, userId);
    const text = query.query?.trim();
    const like = text ? `%${escapeLike(text)}%` : null;
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SupplierRow>(
        `SELECT ${SUPPLIER_COLUMNS} FROM inventory_supplier s
          WHERE ${CAMPUS('s')}
            AND ($4::boolean OR s.active)
            AND ($5::text IS NULL OR s.name ILIKE $5 OR s.phone ILIKE $5 OR s.gstin ILIKE $5)
          ORDER BY lower(s.name), s.id`,
        [reach.everyone, reach.branchIds, query.branchId ?? null, query.includeInactive === true, like],
      );
      return { items: rows.map(supplierOf) };
    });
  }

  async createSupplier(tenantId: string, userId: string, body: CreateSupplier): Promise<SupplierView> {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('A supplier needs a name.');
    const contact = contactOf(body);
    await this.mayWriteAt(tenantId, userId, body.branchId);

    return this.mutateUnique(async (client, audit) => {
      const { rows } = await client.query<SupplierRow>(
        `INSERT INTO inventory_supplier (tenant_id, branch_id, name, phone, email, gstin, address, notes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, branch_id, name, phone, email, gstin, address, notes, active`,
        [tenantId, body.branchId, name, contact.phone, contact.email, contact.gstin, contact.address, contact.notes],
      );
      const supplier = supplierOf(rows[0] as SupplierRow);
      audit({
        action: 'inventory.supplier_added',
        entityType: 'inventory_supplier',
        entityId: supplier.id,
        branchId: supplier.branchId,
        summary: `${supplier.name} was added as a supplier`,
        after: { name: supplier.name, gstin: supplier.gstin },
      });
      return supplier;
    });
  }

  async updateSupplier(
    tenantId: string,
    userId: string,
    supplierId: string,
    body: UpdateSupplier,
  ): Promise<SupplierView> {
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SupplierRow>(
        `SELECT ${SUPPLIER_COLUMNS} FROM inventory_supplier s WHERE s.id = $1`,
        [supplierId],
      );
      return rows[0] ? supplierOf(rows[0]) : undefined;
    });
    if (!current) throw new NotFoundException('No such supplier at this school.');
    await this.mayWriteAt(tenantId, userId, current.branchId);

    const contact = contactOf(body, current);
    const next = {
      name: body.name === undefined ? current.name : body.name.trim(),
      ...contact,
      active: body.active ?? current.active,
    };
    if (!next.name) throw new BadRequestException('A supplier needs a name.');
    if (JSON.stringify(next) === JSON.stringify(pickSupplier(current))) return current;

    return this.mutateUnique(async (client, audit) => {
      const { rows } = await client.query<SupplierRow>(
        `UPDATE inventory_supplier
            SET name = $2, phone = $3, email = $4, gstin = $5, address = $6, notes = $7, active = $8
          WHERE id = $1
          RETURNING id, branch_id, name, phone, email, gstin, address, notes, active`,
        [supplierId, next.name, next.phone, next.email, next.gstin, next.address, next.notes, next.active],
      );
      const supplier = supplierOf(rows[0] as SupplierRow);
      audit({
        action: 'inventory.supplier_changed',
        entityType: 'inventory_supplier',
        entityId: supplier.id,
        branchId: supplier.branchId,
        summary: `${supplier.name} was changed${next.active === current.active ? '' : next.active ? ' and brought back into use' : ' and taken out of use'}`,
        before: pickSupplier(current),
        after: next,
      });
      return supplier;
    });
  }

  // ---------------------------------------------------------- receipts

  /**
   * Stock arrives. A retried key with the same body answers with the original
   * movement and adds nothing.
   */
  async receive(tenantId: string, userId: string, body: ReceiveStock): Promise<Outcome<MovementView>> {
    const item = await this.itemById(tenantId, body.itemId);
    if (!item) throw new NotFoundException('No such item at this school.');
    await this.mayWriteAt(tenantId, userId, item.branchId);
    const today = this.today();
    const on = body.receivedOn ?? today;
    if (!realDay(on)) throw new BadRequestException('receivedOn is not a day on the calendar.');
    if (on > today) throw new BadRequestException('Stock cannot be received on a day that has not come.');
    const label = actorLabel();
    const key = cleanKey(body.idempotencyKey);

    // A retry answers from what is on file; nothing is written, so nothing is audited.
    if (key) {
      const earlier = await this.db.withTenant(tenantId, (client) => this.receiptReplay(client, key, body));
      if (earlier) return earlier;
    }

    try {
      return await this.db.mutate(async (client, audit) => {
        const live = await this.liveItem(client, body.itemId);
        if (!live.active) throw new ConflictException(`${live.name} is out of use and cannot receive stock.`);
        if (body.supplierId) {
          const { rows } = await client.query<{ name: string; active: boolean }>(
            'SELECT name, active FROM inventory_supplier WHERE id = $1 AND branch_id = $2',
            [body.supplierId, live.branch_id],
          );
          if (!rows[0]) throw new NotFoundException('No such supplier at this campus.');
          if (!rows[0].active) throw new ConflictException(`${rows[0].name} is out of use as a supplier.`);
        }

        await client.query('UPDATE inventory_item SET on_hand = on_hand + $2 WHERE id = $1', [body.itemId, body.qty]);
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO inventory_movement
             (tenant_id, branch_id, item_id, kind, qty, supplier_id, bill_ref, unit_cost_paise,
              occurred_on, actor_user_id, actor_label, idempotency_key)
           VALUES ($1, $2, $3, 'received', $4, $5, $6, $7, $8, $9, $10, $11)
           RETURNING id`,
          [
            tenantId,
            live.branch_id,
            body.itemId,
            body.qty,
            body.supplierId ?? null,
            clean(body.billRef),
            body.unitCostPaise ?? null,
            on,
            userId,
            label,
            key,
          ],
        );
        const movement = await this.movementById(client, (rows[0] as { id: string }).id);
        audit({
          action: 'inventory.received',
          entityType: 'inventory_movement',
          entityId: movement.id,
          branchId: movement.branchId,
          summary:
            `${body.qty} ${live.name} received` +
            (movement.supplierName ? ` from ${movement.supplierName}` : '') +
            (movement.billRef ? `, bill ${movement.billRef}` : ''),
          before: { onHand: live.on_hand },
          after: { onHand: live.on_hand + body.qty, unitCostPaise: movement.unitCostPaise },
        });

        return { value: movement, replayed: false };
      });
    } catch (error) {
      // Another request with this key committed between our look and our insert.
      if (key && isUniqueViolation(error, 'inventory_movement_idempotency')) {
        const earlier = await this.db.withTenant(tenantId, (client) => this.receiptReplay(client, key, body));
        if (earlier) return earlier;
      }
      throw error;
    }
  }

  /** The same key: the same body gets the original back, a different one is refused. */
  private async receiptReplay(client: PoolClient, key: string, body: ReceiveStock): Promise<Outcome<MovementView> | undefined> {
    const earlier = await this.movementByKey(client, key);
    if (!earlier) return undefined;
    const same =
      earlier.kind === 'received' &&
      earlier.item_id === body.itemId &&
      earlier.qty === body.qty &&
      earlier.supplier_id === (body.supplierId ?? null) &&
      earlier.bill_ref === clean(body.billRef) &&
      earlier.unit_cost_paise === (body.unitCostPaise ?? null) &&
      (body.receivedOn === undefined || earlier.occurred_on === body.receivedOn);
    if (!same) throw new ConflictException('That idempotency key was already used for a different request.');
    return { value: movementOf(earlier), replayed: true };
  }

  // ------------------------------------------------------------ issues

  /**
   * One hand-over to a pupil, a member of staff or a room.
   *
   * The public method other modules call. Pass `within` to run inside a
   * transaction of the caller's own (S4-API-86 issues a kit to a whole class in
   * one); the work then sits behind a savepoint, so an issue that is refused -
   * short stock, a pupil from another campus - undoes only itself and the
   * caller may carry on with the next pupil. The caller has already decided the
   * user may issue; the campus reach is checked here.
   */
  async issue(
    tenantId: string,
    userId: string,
    body: IssueStock,
    within?: IssueWithin,
  ): Promise<Outcome<IssueView>> {
    if (Number(Boolean(body.studentId)) + Number(Boolean(body.staffId)) + Number(Boolean(body.room?.trim())) !== 1) {
      throw new BadRequestException('Name the holder by studentId, staffId or room: exactly one.');
    }
    const today = this.today();
    if (body.dueOn !== undefined) {
      if (!realDay(body.dueOn)) throw new BadRequestException('dueOn is not a day on the calendar.');
      if (body.dueOn < today) throw new BadRequestException('Something cannot be due before today.');
    }
    const item = within
      ? await this.itemWithin(within.client, body.itemId)
      : await this.itemById(tenantId, body.itemId);
    if (!item) throw new NotFoundException('No such item at this school.');
    await this.mayWriteAt(tenantId, userId, item.branchId);
    const label = actorLabel();
    const key = cleanKey(body.idempotencyKey);
    const room = clean(body.room);
    const note = clean(body.note);
    // A retry answers from what is on file, before any stock is touched, so a
    // replay is never refused for stock that the original already took.
    const replay = async (client: PoolClient) => {
      const earlier = key ? await this.issueByKey(client, key) : undefined;
      return earlier ? this.replayOf(earlier, body, room, note) : undefined;
    };

    try {
      if (within) {
        return (
          (await replay(within.client)) ??
          (await this.issueSaved(within.client, within.audit, tenantId, userId, label, body, today))
        );
      }
      const early = await this.db.withTenant(tenantId, replay);
      if (early) return early;
      return await this.db.mutate((client, audit) =>
        this.issueSaved(client, audit, tenantId, userId, label, body, today),
      );
    } catch (error) {
      if (!(error instanceof RetryWithKey)) throw error;
      // Another request with this key committed between our look and our insert.
      const won = within ? await replay(within.client) : await this.db.withTenant(tenantId, replay);
      if (won) return won;
      throw error;
    }
  }

  private async issueSaved(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    userId: string,
    label: string,
    body: IssueStock,
    today: string,
  ): Promise<Outcome<IssueView>> {
    await client.query('SAVEPOINT inventory_issue');
    try {
      const done = await this.issueNow(client, audit, tenantId, userId, label, body, today);
      await client.query('RELEASE SAVEPOINT inventory_issue');
      return done;
    } catch (error) {
      await client.query('ROLLBACK TO SAVEPOINT inventory_issue');
      throw error;
    }
  }

  private async issueNow(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    userId: string,
    label: string,
    body: IssueStock,
    today: string,
  ): Promise<Outcome<IssueView>> {
    const key = cleanKey(body.idempotencyKey);
    const room = clean(body.room);
    const note = clean(body.note);

    const item = await this.liveItem(client, body.itemId);
    if (!item.active) throw new ConflictException(`${item.name} is out of use and cannot be issued.`);
    const returnable = item.kind === 'returnable';
    if (returnable && !body.dueOn) {
      throw new BadRequestException(`${item.name} is lent, so it needs a due day (dueOn).`);
    }
    if (!returnable && body.dueOn) {
      throw new BadRequestException(`${item.name} is handed over for good, so it has no due day.`);
    }

    // The holder must be at the item's own campus; anything else reads as not found.
    let holder = room ?? '';
    if (!room) {
      const student = Boolean(body.studentId);
      const { rows } = await client.query<{ full_name: string }>(
        `SELECT full_name FROM ${student ? 'student' : 'staff'} WHERE id = $1 AND branch_id = $2`,
        [student ? body.studentId : body.staffId, item.branch_id],
      );
      if (!rows[0]) throw new NotFoundException(`No such ${student ? 'pupil' : 'member of staff'} at this campus.`);
      holder = rows[0].full_name;
    }

    // Take the stock first: the row lock is what makes two issues of the last
    // unit take turns, and the WHERE is what refuses the second.
    const { rows: taken } = await client.query<{ on_hand: number }>(
      `UPDATE inventory_item
          SET on_hand = on_hand - $2, issued_out = issued_out + $3
        WHERE id = $1 AND on_hand >= $2
        RETURNING on_hand`,
      [body.itemId, body.qty, returnable ? body.qty : 0],
    );
    if (!taken[0]) {
      const { rows: left } = await client.query<{ on_hand: number }>(
        'SELECT on_hand FROM inventory_item WHERE id = $1',
        [body.itemId],
      );
      throw new ConflictException(`Only ${left[0]?.on_hand ?? 0} ${item.name} left on this campus.`);
    }

    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO inventory_issue
         (tenant_id, branch_id, item_id, qty, student_id, staff_id, room, issued_on, due_on, state, closed_on,
          note, idempotency_key, issued_by, issued_by_label)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING
       RETURNING id`,
      [
        tenantId,
        item.branch_id,
        body.itemId,
        body.qty,
        body.studentId ?? null,
        body.staffId ?? null,
        room,
        today,
        returnable ? body.dueOn : null,
        returnable ? 'held' : 'closed',
        returnable ? null : today,
        note,
        key,
        userId,
        label,
      ],
    );
    if (!rows[0]) {
      // Our stock decrement is undone by the savepoint when we throw.
      throw new RetryWithKey();
    }
    const issueId = rows[0].id;
    await client.query(
      `INSERT INTO inventory_movement
         (tenant_id, branch_id, item_id, kind, qty, issue_id, occurred_on, actor_user_id, actor_label)
       VALUES ($1, $2, $3, 'issued', $4, $5, $6, $7, $8)`,
      [tenantId, item.branch_id, body.itemId, body.qty, issueId, today, userId, label],
    );
    const issue = await this.issueById(client, issueId, today);
    audit({
      action: 'inventory.issued',
      entityType: 'inventory_issue',
      entityId: issue.id,
      branchId: issue.branchId,
      summary:
        `${body.qty} ${item.name} ${returnable ? `lent to ${holder}, due ${body.dueOn}` : `given to ${holder}`}`,
      before: { onHand: item.on_hand },
      after: { onHand: taken[0].on_hand, kind: item.kind, holder: issue.holder, dueOn: issue.dueOn },
    });
    return { value: issue, replayed: false };
  }

  /** The same key: the same body gets the original back, a different one is refused. */
  private replayOf(earlier: IssueView, body: IssueStock, room: string | null, note: string | null): Outcome<IssueView> {
    const same =
      earlier.itemId === body.itemId &&
      earlier.qty === body.qty &&
      earlier.holder.id === (body.studentId ?? body.staffId ?? null) &&
      (room === null || earlier.holder.name.toLowerCase() === room.toLowerCase()) &&
      earlier.dueOn === (body.dueOn ?? null) &&
      earlier.note === note;
    if (!same) throw new ConflictException('That idempotency key was already used for a different request.');
    return { value: earlier, replayed: true };
  }

  async returnIssue(
    tenantId: string,
    userId: string,
    issueId: string,
    body: ReturnIssue,
  ): Promise<Outcome<IssueView>> {
    const returned = body.returned ?? 0;
    const lost = body.lost ?? 0;
    const damaged = body.damaged ?? 0;
    if (returned + lost + damaged < 1) {
      throw new BadRequestException('Say how many came back, how many were lost and how many were damaged.');
    }
    const reason = clean(body.reason);
    if (lost + damaged > 0 && !reason) {
      throw new BadRequestException('A reason is needed when anything is lost or damaged.');
    }
    const today = this.today();
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>(
        'SELECT branch_id FROM inventory_issue WHERE id = $1',
        [issueId],
      );
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such issue at this school.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);
    const label = actorLabel();
    const key = cleanKey(body.idempotencyKey);

    const replayed = async (client: PoolClient): Promise<Outcome<IssueView> | undefined> => {
      if (!key) return undefined;
      const { rows: earlier } = await client.query<{ issue_id: string }>(
        'SELECT issue_id FROM inventory_movement WHERE idempotency_key LIKE $1 LIMIT 1',
        [`${escapeLike(key)}#%`],
      );
      if (!earlier[0]) return undefined;
      if (earlier[0].issue_id !== issueId) {
        throw new ConflictException('That idempotency key was already used for a different request.');
      }
      return { value: await this.issueById(client, issueId, today), replayed: true };
    };
    const early = await this.db.withTenant(tenantId, replayed);
    if (early) return early;

    try {
    return await this.db.mutate(async (client, audit) => {
      const { rows: locked } = await client.query<{
        item_id: string;
        qty: number;
        due_on: string | null;
        returned_qty: number;
        lost_qty: number;
        damaged_qty: number;
      }>(
        `SELECT item_id, qty, to_char(due_on, 'YYYY-MM-DD') AS due_on, returned_qty, lost_qty, damaged_qty
           FROM inventory_issue WHERE id = $1 FOR UPDATE`,
        [issueId],
      );
      const row = locked[0] as NonNullable<(typeof locked)[number]>;

      const item = await this.liveItem(client, row.item_id);
      if (row.due_on === null) {
        throw new ConflictException(`${item.name} was handed over for good, so there is nothing to take back.`);
      }
      const outstanding = row.qty - row.returned_qty - row.lost_qty - row.damaged_qty;
      if (outstanding === 0) throw new ConflictException('Everything in this issue is already accounted for.');
      if (returned + lost + damaged > outstanding) {
        throw new ConflictException(`Only ${outstanding} of this issue ${outstanding === 1 ? 'is' : 'are'} still out.`);
      }

      const closes = returned + lost + damaged === outstanding;
      await client.query(
        `UPDATE inventory_issue
            SET returned_qty = returned_qty + $2, lost_qty = lost_qty + $3, damaged_qty = damaged_qty + $4,
                state = $5, closed_on = $6
          WHERE id = $1`,
        [issueId, returned, lost, damaged, closes ? 'closed' : 'held', closes ? today : null],
      );
      await client.query(
        'UPDATE inventory_item SET on_hand = on_hand + $2, issued_out = issued_out - $3 WHERE id = $1',
        [row.item_id, returned, returned + lost + damaged],
      );
      for (const [kind, qty] of [
        ['returned', returned],
        ['lost', lost],
        ['damaged', damaged],
      ] as const) {
        if (qty === 0) continue;
        await client.query(
          `INSERT INTO inventory_movement
             (tenant_id, branch_id, item_id, kind, qty, issue_id, reason, occurred_on, actor_user_id, actor_label,
              idempotency_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          [
            tenantId,
            current.branch_id,
            row.item_id,
            kind,
            qty,
            issueId,
            kind === 'returned' ? null : reason,
            today,
            userId,
            label,
            key ? `${key}#${kind}` : null,
          ],
        );
      }
      const issue = await this.issueById(client, issueId, today);
      const parts = [
        returned ? `${returned} returned` : '',
        lost ? `${lost} lost` : '',
        damaged ? `${damaged} damaged` : '',
      ].filter(Boolean);
      audit({
        action: 'inventory.returned',
        entityType: 'inventory_issue',
        entityId: issueId,
        branchId: current.branch_id,
        summary: `${item.name} from ${issue.holder.name}: ${parts.join(', ')}${closes ? ' (closed)' : ''}`,
        ...(reason ? { reason } : {}),
        before: { returned: row.returned_qty, lost: row.lost_qty, damaged: row.damaged_qty, onHand: item.on_hand },
        after: {
          returned: issue.returnedQty,
          lost: issue.lostQty,
          damaged: issue.damagedQty,
          onHand: item.on_hand + returned,
          state: issue.state,
        },
      });
      return { value: issue, replayed: false };
    });
    } catch (error) {
      if (key && isUniqueViolation(error, 'inventory_movement_idempotency')) {
        const won = await this.db.withTenant(tenantId, replayed);
        if (won) return won;
      }
      throw error;
    }
  }

  // ------------------------------------------- write-offs and corrections

  async writeOff(tenantId: string, userId: string, body: WriteOff): Promise<MovementView> {
    const reason = body.reason.trim();
    if (!reason) throw new BadRequestException('A write-off needs a reason.');
    const item = await this.itemById(tenantId, body.itemId);
    if (!item) throw new NotFoundException('No such item at this school.');
    await this.mayWriteAt(tenantId, userId, item.branchId);
    const label = actorLabel();
    const today = this.today();

    return this.db.mutate(async (client, audit) => {
      const { rows: taken } = await client.query<{ on_hand: number }>(
        'UPDATE inventory_item SET on_hand = on_hand - $2 WHERE id = $1 AND on_hand >= $2 RETURNING on_hand',
        [body.itemId, body.qty],
      );
      if (!taken[0]) {
        const live = await this.liveItem(client, body.itemId);
        throw new ConflictException(`Only ${live.on_hand} ${live.name} on the shelf to write off.`);
      }
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO inventory_movement
           (tenant_id, branch_id, item_id, kind, qty, reason, occurred_on, actor_user_id, actor_label)
         VALUES ($1, $2, $3, 'written_off', $4, $5, $6, $7, $8) RETURNING id`,
        [tenantId, item.branchId, body.itemId, body.qty, reason, today, userId, label],
      );
      const movement = await this.movementById(client, (rows[0] as { id: string }).id);
      audit({
        action: 'inventory.written_off',
        entityType: 'inventory_movement',
        entityId: movement.id,
        branchId: item.branchId,
        summary: `${body.qty} ${item.name} written off`,
        reason,
        before: { onHand: taken[0].on_hand + body.qty },
        after: { onHand: taken[0].on_hand },
      });
      return movement;
    });
  }

  async correct(tenantId: string, userId: string, body: CorrectStock): Promise<MovementView> {
    const reason = body.reason.trim();
    if (!reason) throw new BadRequestException('A correction needs a reason.');
    const item = await this.itemById(tenantId, body.itemId);
    if (!item) throw new NotFoundException('No such item at this school.');
    await this.mayWriteAt(tenantId, userId, item.branchId);
    const label = actorLabel();
    const today = this.today();

    return this.db.mutate(async (client, audit) => {
      const { rows: locked } = await client.query<{ on_hand: number }>(
        'SELECT on_hand FROM inventory_item WHERE id = $1 FOR UPDATE',
        [body.itemId],
      );
      const before = (locked[0] as { on_hand: number }).on_hand;
      const delta = body.countedQty - before;
      if (delta === 0) throw new ConflictException(`The count of ${item.name} already matches the books.`);
      await client.query('UPDATE inventory_item SET on_hand = $2 WHERE id = $1', [body.itemId, body.countedQty]);
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO inventory_movement
           (tenant_id, branch_id, item_id, kind, qty, reason, occurred_on, actor_user_id, actor_label)
         VALUES ($1, $2, $3, 'corrected', $4, $5, $6, $7, $8) RETURNING id`,
        [tenantId, item.branchId, body.itemId, delta, reason, today, userId, label],
      );
      const movement = await this.movementById(client, (rows[0] as { id: string }).id);
      audit({
        action: 'inventory.corrected',
        entityType: 'inventory_movement',
        entityId: movement.id,
        branchId: item.branchId,
        summary: `${item.name} counted at ${body.countedQty}, books said ${before} (${delta > 0 ? '+' : ''}${delta})`,
        reason,
        before: { onHand: before },
        after: { onHand: body.countedQty },
      });
      return movement;
    });
  }

  // ----------------------------------------------------------- reading

  async listMovements(tenantId: string, userId: string, query: MovementListQuery): Promise<MovementPage> {
    const reach = await this.reachOf(tenantId, userId);
    const limit = query.limit ?? DEFAULT_MOVEMENTS;
    if (query.from && !realDay(query.from)) throw new BadRequestException('from is not a day on the calendar.');
    if (query.to && !realDay(query.to)) throw new BadRequestException('to is not a day on the calendar.');
    if (query.from && query.to && query.from > query.to) throw new BadRequestException('from is after to.');
    let after: string | null = null;
    if (query.cursor) {
      if (!UUID.test(query.cursor)) throw new BadRequestException('That cursor is not one of ours.');
      after = query.cursor;
    }
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<MovementRow>(
        `${MOVEMENT_SELECT}
          WHERE ${CAMPUS('m')}
            AND ($4::uuid IS NULL OR m.item_id = $4::uuid)
            AND ($5::text IS NULL OR m.kind = $5)
            AND ($6::date IS NULL OR m.occurred_on >= $6::date)
            AND ($7::date IS NULL OR m.occurred_on <= $7::date)
            AND ($8::uuid IS NULL OR m.id < $8::uuid)
          ORDER BY m.id DESC
          LIMIT $9`,
        [
          reach.everyone,
          reach.branchIds,
          query.branchId ?? null,
          query.itemId ?? null,
          query.kind ?? null,
          query.from ?? null,
          query.to ?? null,
          after,
          limit + 1,
        ],
      );
      const page = rows.slice(0, limit);
      return {
        items: page.map(movementOf),
        nextCursor: rows.length > limit && page.length ? (page[page.length - 1] as MovementRow).id : null,
      };
    });
  }

  async listIssues(tenantId: string, userId: string, query: IssueListQuery): Promise<IssueList> {
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<IssueRow>(
        `${ISSUE_SELECT}
          WHERE ${CAMPUS('n')}
            AND ($4::text IS NULL OR n.state = $4)
            AND (NOT $5::boolean OR (n.state = 'held' AND n.due_on < $6::date))
            AND ($7::uuid IS NULL OR n.item_id = $7::uuid)
          ORDER BY (n.state = 'held') DESC, n.due_on ASC NULLS LAST, n.id DESC
          LIMIT $8`,
        [
          reach.everyone,
          reach.branchIds,
          query.branchId ?? null,
          query.state ?? null,
          query.overdue === true,
          today,
          query.itemId ?? null,
          query.limit ?? DEFAULT_ISSUES,
        ],
      );
      return { items: rows.map((r) => issueOf(r, today)) };
    });
  }

  /** What one pupil, one member of staff or one room holds: returnables still out, and consumables given. */
  async holdings(tenantId: string, userId: string, query: HoldingsQuery): Promise<HoldingsView> {
    return this.holdingsWithin(tenantId, await this.reachOf(tenantId, userId), query);
  }

  /**
   * [holdings] within a reach already settled: a grant's campuses, or - for a
   * person's own items (S4-MOB-29, KitSelfService) - everyone, once the caller
   * has been proved to be the holder or their guardian.
   */
  async holdingsWithin(tenantId: string, reach: Reach, query: HoldingsQuery): Promise<HoldingsView> {
    const room = clean(query.room);
    if (Number(Boolean(query.studentId)) + Number(Boolean(query.staffId)) + Number(Boolean(room)) !== 1) {
      throw new BadRequestException('Name one holder: studentId, staffId or room.');
    }
    const today = this.today();
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null];
      let holder: HolderView;
      let filter: string;
      if (room) {
        holder = { kind: 'room', id: null, name: room, label: null };
        filter = 'lower(n.room) = lower($4::text)';
      } else {
        const student = Boolean(query.studentId);
        const { rows } = await client.query<{ id: string; name: string; label: string | null }>(
          student
            ? `SELECT st.id, st.full_name AS name,
                      nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '') AS label
                 FROM student st
                 LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
                 LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
                WHERE st.id = $4 AND ${CAMPUS('st')}`
            : `SELECT sf.id, sf.full_name AS name, sf.employee_no AS label
                 FROM staff sf WHERE sf.id = $4 AND ${CAMPUS('sf')}`,
          [...args, query.studentId ?? query.staffId],
        );
        if (!rows[0]) throw new NotFoundException(`No such ${student ? 'pupil' : 'member of staff'} here.`);
        holder = { kind: student ? 'student' : 'staff', id: rows[0].id, name: rows[0].name, label: rows[0].label };
        filter = student ? 'n.student_id = $4::uuid' : 'n.staff_id = $4::uuid';
      }
      const { rows } = await client.query<IssueRow>(
        `${ISSUE_SELECT}
          WHERE ${CAMPUS('n')} AND ${filter} AND (n.state = 'held' OR i.kind = 'consumable')
            -- A kit hand-out undone as a mistake (S4-API-86) gave its units back: not held.
            AND NOT EXISTS (SELECT 1 FROM kit_handout kh WHERE kh.inventory_issue_id = n.id AND kh.state = 'undone')
          ORDER BY n.issued_on DESC, n.id DESC`,
        [...args, room ?? query.studentId ?? query.staffId],
      );
      return { holder, items: rows.map((r) => issueOf(r, today)) };
    });
  }

  async reorder(tenantId: string, userId: string, query: InventoryCampusQuery): Promise<ReorderList> {
    const reach = await this.reachOf(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<ItemRow & { branch_name: string }>(
        `SELECT ${ITEM_COLUMNS}, b.name AS branch_name
           FROM inventory_item i
           JOIN branch b ON b.tenant_id = i.tenant_id AND b.id = i.branch_id
          WHERE ${CAMPUS('i')} AND i.active AND i.reorder_level > 0 AND i.on_hand <= i.reorder_level
          ORDER BY lower(b.name), (i.on_hand - i.reorder_level), lower(i.name), i.id`,
        [reach.everyone, reach.branchIds, query.branchId ?? null],
      );
      return {
        items: rows.map((r) => ({
          ...itemOf(r),
          branchName: r.branch_name,
          shortBy: r.reorder_level - r.on_hand + 1,
        })),
      };
    });
  }

  async summary(tenantId: string, userId: string, query: InventoryCampusQuery): Promise<InventorySummary> {
    const reach = await this.reachOf(tenantId, userId);
    const today = this.today();
    const year = academicYearOf(new Date());
    const start = Number(year.slice(0, 4));
    const from = `${start}-04-01`;
    const to = `${start + 1}-03-31`;
    const args = [reach.everyone, reach.branchIds, query.branchId ?? null];

    return this.db.withTenant(tenantId, async (client) => {
      const { rows: branches } = await client.query<{ id: string; name: string }>(
        `SELECT b.id, b.name FROM branch b
          WHERE ($1::boolean OR b.id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR b.id = $3::uuid)
          ORDER BY lower(b.name), b.id`,
        args,
      );
      const { rows: stock } = await client.query<{
        branch_id: string;
        items: string;
        low: string;
        out: string;
      }>(
        `SELECT i.branch_id, count(*) AS items,
                count(*) FILTER (WHERE i.reorder_level > 0 AND i.on_hand <= i.reorder_level) AS low,
                coalesce(sum(i.issued_out), 0) AS out
           FROM inventory_item i WHERE i.active AND ${CAMPUS('i')} GROUP BY i.branch_id`,
        args,
      );
      const { rows: overdue } = await client.query<{ branch_id: string; n: string }>(
        `SELECT n.branch_id, count(*) AS n FROM inventory_issue n
          WHERE n.state = 'held' AND n.due_on < $4::date AND ${CAMPUS('n')} GROUP BY n.branch_id`,
        [...args, today],
      );
      const { rows: moved } = await client.query<{ branch_id: string; kind: string; qty: string }>(
        `SELECT m.branch_id, m.kind, sum(m.qty) AS qty FROM inventory_movement m
          WHERE m.kind IN ('written_off', 'lost', 'damaged') AND m.occurred_on BETWEEN $4::date AND $5::date
            AND ${CAMPUS('m')}
          GROUP BY m.branch_id, m.kind`,
        [...args, from, to],
      );
      const figures = (branchId: string): SummaryFigures => {
        const s = stock.find((r) => r.branch_id === branchId);
        const qty = (kinds: string[]) =>
          moved.filter((r) => r.branch_id === branchId && kinds.includes(r.kind)).reduce((n, r) => n + Number(r.qty), 0);
        return {
          items: Number(s?.items ?? 0),
          lowStock: Number(s?.low ?? 0),
          returnablesOut: Number(s?.out ?? 0),
          overdueIssues: Number(overdue.find((r) => r.branch_id === branchId)?.n ?? 0),
          writtenOffThisYear: qty(['written_off']),
          lostOrDamagedThisYear: qty(['lost', 'damaged']),
        };
      };
      const campuses: CampusSummary[] = branches.map((b) => ({ branchId: b.id, branchName: b.name, ...figures(b.id) }));
      const total = campuses.reduce<SummaryFigures>(
        (t, c) => ({
          items: t.items + c.items,
          lowStock: t.lowStock + c.lowStock,
          returnablesOut: t.returnablesOut + c.returnablesOut,
          overdueIssues: t.overdueIssues + c.overdueIssues,
          writtenOffThisYear: t.writtenOffThisYear + c.writtenOffThisYear,
          lostOrDamagedThisYear: t.lostOrDamagedThisYear + c.lostOrDamagedThisYear,
        }),
        { items: 0, lowStock: 0, returnablesOut: 0, overdueIssues: 0, writtenOffThisYear: 0, lostOrDamagedThisYear: 0 },
      );
      return { academicYear: year, total, campuses };
    });
  }

  // ----------------------------------------------------------- helpers

  /** A mutation whose only conflicts are duplicate item or supplier names. */
  private async mutateUnique<T>(fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>): Promise<T> {
    try {
      return await this.db.mutate(fn);
    } catch (error) {
      if (isUniqueViolation(error, 'inventory_item_name_unique')) {
        throw new ConflictException('This campus already has an item with that name.');
      }
      if (isUniqueViolation(error, 'inventory_supplier_name_unique')) {
        throw new ConflictException('This campus already has a supplier with that name.');
      }
      throw error;
    }
  }

  private async itemById(tenantId: string, itemId: string): Promise<ItemView | undefined> {
    return this.db.withTenant(tenantId, (client) => this.itemWithin(client, itemId));
  }

  private async itemWithin(client: PoolClient, itemId: string): Promise<ItemView | undefined> {
    const { rows } = await client.query<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM inventory_item i WHERE i.id = $1`, [itemId]);
    return rows[0] ? itemOf(rows[0]) : undefined;
  }

  private async liveItem(client: PoolClient, itemId: string): Promise<ItemRow> {
    const { rows } = await client.query<ItemRow>(`SELECT ${ITEM_COLUMNS} FROM inventory_item i WHERE i.id = $1`, [itemId]);
    if (!rows[0]) throw new NotFoundException('No such item at this school.');
    return rows[0];
  }

  private async movementById(client: PoolClient, id: string): Promise<MovementView> {
    const { rows } = await client.query<MovementRow>(`${MOVEMENT_SELECT} WHERE m.id = $1`, [id]);
    return movementOf(rows[0] as MovementRow);
  }

  private async movementByKey(client: PoolClient, key: string): Promise<MovementRow | undefined> {
    const { rows } = await client.query<MovementRow>(`${MOVEMENT_SELECT} WHERE m.idempotency_key = $1`, [key]);
    return rows[0];
  }

  private async issueById(client: PoolClient, id: string, today: string): Promise<IssueView> {
    const { rows } = await client.query<IssueRow>(`${ISSUE_SELECT} WHERE n.id = $1`, [id]);
    return issueOf(rows[0] as IssueRow, today);
  }

  private async issueByKey(client: PoolClient, key: string): Promise<IssueView | undefined> {
    const { rows } = await client.query<IssueRow>(`${ISSUE_SELECT} WHERE n.idempotency_key = $1`, [key]);
    return rows[0] ? issueOf(rows[0], this.today()) : undefined;
  }
}

/** Raised inside the issue savepoint when a concurrent request with our key won; the caller retries as a replay. */
class RetryWithKey extends ConflictException {
  constructor() {
    super('The same request is already being processed. Try again.');
  }
}

// ---------------------------------------------------------------- pure

/** The campus filter every read shares: $1 everyone, $2 campuses reached, $3 one campus asked for. */
const CAMPUS = (alias: string) =>
  `($1::boolean OR ${alias}.branch_id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

function itemOf(row: ItemRow): ItemView {
  return {
    id: row.id,
    branchId: row.branch_id,
    name: row.name,
    category: row.category,
    unit: row.unit,
    kind: row.kind,
    reorderLevel: row.reorder_level,
    onHand: row.on_hand,
    issuedOut: row.issued_out,
    low: row.reorder_level > 0 && row.on_hand <= row.reorder_level,
    active: row.active,
  };
}

function pickItem(i: ItemView) {
  return { name: i.name, category: i.category, unit: i.unit, reorderLevel: i.reorderLevel, active: i.active };
}

function supplierOf(row: SupplierRow): SupplierView {
  return {
    id: row.id,
    branchId: row.branch_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    gstin: row.gstin,
    address: row.address,
    notes: row.notes,
    active: row.active,
  };
}

function pickSupplier(s: SupplierView) {
  return {
    name: s.name,
    phone: s.phone,
    email: s.email,
    gstin: s.gstin,
    address: s.address,
    notes: s.notes,
    active: s.active,
  };
}

/** Contact fields, trimmed, checked loosely, with an empty string clearing one. */
function contactOf(
  body: { phone?: string; email?: string; gstin?: string; address?: string; notes?: string },
  current?: SupplierView,
) {
  const field = (given: string | undefined, was: string | null | undefined) =>
    given === undefined ? (was ?? null) : clean(given);
  const gstin = field(body.gstin, current?.gstin)?.toUpperCase() ?? null;
  if (gstin !== null && !GSTIN.test(gstin)) {
    throw new BadRequestException('A GSTIN is 15 letters and digits, like 29ABCDE1234F1Z5.');
  }
  const email = field(body.email, current?.email);
  if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new BadRequestException('That email address does not look right.');
  }
  return {
    phone: field(body.phone, current?.phone),
    email,
    gstin,
    address: field(body.address, current?.address),
    notes: field(body.notes, current?.notes),
  };
}

function movementOf(row: MovementRow): MovementView {
  return {
    id: row.id,
    branchId: row.branch_id,
    itemId: row.item_id,
    itemName: row.item_name,
    kind: row.kind,
    qty: row.qty,
    supplierId: row.supplier_id,
    supplierName: row.supplier_name,
    billRef: row.bill_ref,
    unitCostPaise: row.unit_cost_paise,
    issueId: row.issue_id,
    reason: row.reason,
    occurredOn: row.occurred_on,
    actor: row.actor_label,
  };
}

function issueOf(row: IssueRow, today: string): IssueView {
  const outstanding = row.due_on === null ? 0 : row.qty - row.returned_qty - row.lost_qty - row.damaged_qty;
  return {
    id: row.id,
    branchId: row.branch_id,
    itemId: row.item_id,
    itemName: row.item_name,
    kind: row.kind,
    unit: row.unit,
    qty: row.qty,
    holder: {
      kind: row.student_id ? 'student' : row.staff_id ? 'staff' : 'room',
      id: row.student_id ?? row.staff_id,
      name: row.holder_name as string,
      label: row.holder_label,
    },
    issuedOn: row.issued_on,
    dueOn: row.due_on,
    returnedQty: row.returned_qty,
    lostQty: row.lost_qty,
    damagedQty: row.damaged_qty,
    outstandingQty: outstanding,
    state: row.state,
    closedOn: row.closed_on,
    overdue: row.state === 'held' && row.due_on !== null && row.due_on < today,
    note: row.note,
    issuedBy: row.issued_by_label,
  };
}

function realDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function cleanKey(value: string | undefined): string | null {
  return clean(value);
}

function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  const e = error as { code?: string; constraint?: string } | undefined;
  return e?.code === '23505' && e.constraint === constraint;
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}
