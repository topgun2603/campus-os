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
import { InventoryService } from './inventory.service';
import { billKitHandout, cancelKitCharge, type KitChargeInput } from './kit-charges';
import type { HolderView, ItemKind } from './inventory.dto';
import type {
  BulkHandoutResult,
  Collector,
  HandOut,
  HandOutBulk,
  HandoutLineInput,
  HandoutList,
  HandoutListQuery,
  HandoutResult,
  HandoutState,
  HandoutView,
  KitSheet,
  PendingList,
  SheetCell,
  SheetLine,
  SheetQuery,
  SheetRow,
  ShortLine,
  UndoHandout,
} from './kit-handouts.dto';

const NOT_AT_CAMPUS = 'Not permitted at this campus.';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

interface KitLine {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  itemKind: ItemKind;
  qty: number;
  charged: boolean;
  /** Integer paise when charged (0286), else null. */
  pricePaise: number | null;
}

interface Kit {
  id: string;
  branchId: string;
  name: string;
  academicYear: string;
  forKind: 'class' | 'staff';
  classId: string | null;
  className: string | null;
  sectionId: string | null;
  sectionName: string | null;
  designation: string | null;
  active: boolean;
  lines: KitLine[];
}

/** A pupil or member of staff, as the hand-out needs them. */
interface Person {
  kind: 'student' | 'staff';
  id: string;
  name: string;
  label: string | null;
  sectionName: string | null;
}

interface Collected {
  by: Collector;
  guardianUserId: string | null;
  name: string | null;
  relationship: string | null;
}

interface HandoutRow {
  id: string;
  branch_id: string;
  kit_id: string;
  kit_name: string;
  kit_line_id: string;
  item_id: string;
  item_name: string;
  unit: string;
  item_kind: ItemKind;
  qty: number;
  student_id: string | null;
  staff_id: string | null;
  holder_name: string;
  holder_label: string | null;
  collected_by: Collector;
  guardian_user_id: string | null;
  collected_by_name: string | null;
  collected_relationship: string | null;
  handed_on: string;
  handed_by_label: string;
  note: string | null;
  state: HandoutState;
  inventory_issue_id: string;
  due_on: string | null;
  undone_on: string | null;
  undone_by_label: string | null;
  undo_reason: string | null;
  charge_qty: number | null;
  charge_unit_paise: string | null;
  charge_paise: string | null;
  charge_state: 'billed' | 'cancelled' | null;
  charge_invoice_id: string | null;
  charge_invoice_number: string | null;
}

const HANDOUT_SELECT = `
  SELECT h.id, h.branch_id, h.kit_id, k.name AS kit_name, h.kit_line_id, l.item_id, i.name AS item_name, i.unit,
         i.kind AS item_kind, h.qty, h.student_id, h.staff_id,
         coalesce(st.full_name, sf.full_name) AS holder_name,
         CASE WHEN st.id IS NOT NULL THEN nullif(btrim(coalesce(c.name, '') || ' ' || coalesce(sec.name, '')), '')
              ELSE sf.employee_no END AS holder_label,
         h.collected_by, h.guardian_user_id, h.collected_by_name, h.collected_relationship,
         to_char(h.handed_on, 'YYYY-MM-DD') AS handed_on, h.handed_by_label, h.note, h.state,
         h.inventory_issue_id, to_char(n.due_on, 'YYYY-MM-DD') AS due_on,
         to_char(h.undone_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS undone_on,
         h.undone_by_label, h.undo_reason,
         ch.qty AS charge_qty, ch.unit_price_paise AS charge_unit_paise, ch.amount_paise AS charge_paise,
         ch.state AS charge_state, ch.invoice_id AS charge_invoice_id, inv.number AS charge_invoice_number
    FROM kit_handout h
    JOIN inventory_kit k ON k.tenant_id = h.tenant_id AND k.id = h.kit_id
    JOIN inventory_kit_line l ON l.tenant_id = h.tenant_id AND l.id = h.kit_line_id
    JOIN inventory_item i ON i.tenant_id = l.tenant_id AND i.id = l.item_id
    JOIN inventory_issue n ON n.tenant_id = h.tenant_id AND n.id = h.inventory_issue_id
    LEFT JOIN student st ON st.tenant_id = h.tenant_id AND st.id = h.student_id
    LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
    LEFT JOIN class c ON c.tenant_id = sec.tenant_id AND c.id = sec.class_id
    LEFT JOIN staff sf ON sf.tenant_id = h.tenant_id AND sf.id = h.staff_id
    LEFT JOIN kit_handout_charge ch ON ch.tenant_id = h.tenant_id AND ch.kit_handout_id = h.id
    LEFT JOIN invoice inv ON inv.tenant_id = ch.tenant_id AND inv.id = ch.invoice_id`;

const CAMPUS = (alias: string) =>
  `($1::boolean OR ${alias}.branch_id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

/** Thrown inside a transaction that found its own request already done; carries the answer out. */
class Replayed extends Error {
  constructor(readonly result: HandoutResult) {
    super('replayed');
  }
}

/** Short stock: nothing for this person moved. Carries what was short, so a bulk run can report it per pupil. */
class ShortStock extends ConflictException {
  constructor(
    message: string,
    readonly lines: ShortLine[],
  ) {
    super(message);
  }
}

/**
 * Handing kits out (S4-API-86, ADR-0029): a section's sheet of who has received
 * what, and the ticks that make it so.
 *
 * **Stock moves through the inventory issue, not beside it.** Each line handed
 * over is an S4-API-46 issue made by InventoryService.issue inside the request's
 * own transaction, so the count, the ledger and a pupil's holdings are already
 * right, an empty shelf is refused with a sentence, and a returnable still comes
 * back through the return that exists. A kit_handout row is written beside it to
 * say which kit line, who collected it and on what day.
 *
 * **Pending is derived**: the line's quantity less the hand-outs not undone, so
 * a mid-year (term 2) kit is just lines still owed, and a pupil who moves section
 * keeps what they hold and is owed the rest wherever they are.
 *
 * **A retry is not a second hand-out.** Every request carries an idempotency
 * key; the same key answers with the original rows and moves no stock.
 *
 * **Short stock is never dropped silently.** The whole request is refused with a
 * sentence naming the item, unless `partial` says to hand over what can be; then
 * the short lines come back in the answer.
 *
 * **Who may** is the `inventory` module (R reads, W hands out and undoes) and a
 * grant that reaches the kit's campus.
 *
 * **A charged line handed to a pupil is billed** (S4-API-87, kit-charges.ts): one
 * fee invoice per pupil per request, inside the same transaction or savepoint, so
 * a refused or replayed hand-out bills nothing; staff are never charged.
 */
@Injectable()
export class KitHandoutsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly inventory: InventoryService,
  ) {}

  // ------------------------------------------------------------- reach

  private async reachOf(tenantId: string, userId: string): Promise<Reach> {
    const scope = await this.scope.studentScope(tenantId, userId);
    return { everyone: scope.everyone, branchIds: scope.branchIds };
  }

  private async mayWriteAt(tenantId: string, userId: string, branchId: string): Promise<void> {
    const exists = await this.db.withTenant(tenantId, async (client) => {
      const { rowCount } = await client.query('SELECT 1 FROM branch WHERE id = $1', [branchId]);
      return (rowCount ?? 0) > 0;
    });
    if (!exists) throw new ForbiddenException(NOT_AT_CAMPUS);
    const reach = await this.reachOf(tenantId, userId);
    if (!(reach.everyone || reach.branchIds.includes(branchId))) throw new ForbiddenException(NOT_AT_CAMPUS);
  }

  /** A kit the caller may see; another school's, another campus's or a made-up one reads as not found. */
  private async kitFor(tenantId: string, userId: string, kitId: string): Promise<Kit> {
    const reach = await this.reachOf(tenantId, userId);
    const kit = await this.db.withTenant(tenantId, (client) => this.loadKit(client, kitId));
    if (!kit || !(reach.everyone || reach.branchIds.includes(kit.branchId))) {
      throw new NotFoundException('No such kit at this school.');
    }
    return kit;
  }

  private async loadKit(client: PoolClient, kitId: string): Promise<Kit | undefined> {
    const { rows } = await client.query<{
      id: string;
      branch_id: string;
      name: string;
      academic_year: string;
      for_kind: 'class' | 'staff';
      class_id: string | null;
      class_name: string | null;
      section_id: string | null;
      section_name: string | null;
      designation: string | null;
      active: boolean;
    }>(
      `SELECT k.id, k.branch_id, k.name, k.academic_year, k.for_kind, k.class_id, c.name AS class_name,
              k.section_id, s.name AS section_name, k.designation, k.active
         FROM inventory_kit k
         LEFT JOIN class c ON c.tenant_id = k.tenant_id AND c.id = k.class_id
         LEFT JOIN section s ON s.tenant_id = k.tenant_id AND s.id = k.section_id
        WHERE k.id = $1`,
      [kitId],
    );
    const k = rows[0];
    if (!k) return undefined;
    const { rows: lines } = await client.query<{
      id: string;
      item_id: string;
      item_name: string;
      unit: string;
      item_kind: ItemKind;
      qty: number;
      charged: boolean;
      price_paise: number | null;
    }>(
      `SELECT l.id, l.item_id, i.name AS item_name, i.unit, i.kind AS item_kind, l.qty, l.charged, l.price_paise
         FROM inventory_kit_line l
         JOIN inventory_item i ON i.tenant_id = l.tenant_id AND i.id = l.item_id
        WHERE l.kit_id = $1
        ORDER BY l.ordinal, l.id`,
      [kitId],
    );
    return {
      id: k.id,
      branchId: k.branch_id,
      name: k.name,
      academicYear: k.academic_year,
      forKind: k.for_kind,
      classId: k.class_id,
      className: k.class_name,
      sectionId: k.section_id,
      sectionName: k.section_name,
      designation: k.designation,
      active: k.active,
      lines: lines.map((l) => ({
        id: l.id,
        itemId: l.item_id,
        itemName: l.item_name,
        unit: l.unit,
        itemKind: l.item_kind,
        qty: l.qty,
        charged: l.charged,
        pricePaise: l.charged && l.price_paise !== null ? Number(l.price_paise) : null,
      })),
    };
  }

  // -------------------------------------------------------------- reads

  async sheet(tenantId: string, userId: string, kitId: string, query: SheetQuery): Promise<KitSheet> {
    const kit = await this.kitFor(tenantId, userId, kitId);
    return this.db.withTenant(tenantId, async (client) => {
      const sectionName = await this.sectionOf(client, kit, query.sectionId);
      const built = await this.buildSheet(client, kit, query.sectionId);
      return {
        kitId: kit.id,
        kitName: kit.name,
        forKind: kit.forKind,
        branchId: kit.branchId,
        className: kit.className,
        sectionName: sectionName ?? kit.sectionName,
        designation: kit.designation,
        active: kit.active,
        lines: built.lines,
        rows: built.rows,
        peopleCount: built.rows.length,
        completeCount: built.rows.filter((r) => r.complete).length,
      };
    });
  }

  async pending(tenantId: string, userId: string, kitId: string, query: SheetQuery): Promise<PendingList> {
    const kit = await this.kitFor(tenantId, userId, kitId);
    return this.db.withTenant(tenantId, async (client) => {
      await this.sectionOf(client, kit, query.sectionId);
      const { rows } = await this.buildSheet(client, kit, query.sectionId);
      const names = new Map(kit.lines.map((l) => [l.id, l.itemName]));
      return {
        kitId: kit.id,
        kitName: kit.name,
        items: rows
          .filter((r) => !r.complete)
          .map((r) => ({
            holder: r.holder,
            sectionName: r.sectionName,
            lines: r.cells
              .filter((c) => c.pendingQty > 0)
              .map((c) => ({ kitLineId: c.kitLineId, itemName: names.get(c.kitLineId) as string, pendingQty: c.pendingQty })),
          })),
      };
    });
  }

  /** What one pupil or member of staff has received from kits, newest first, undone ones marked. */
  async list(tenantId: string, userId: string, query: HandoutListQuery): Promise<HandoutList> {
    return this.listWithin(tenantId, await this.reachOf(tenantId, userId), query);
  }

  /** [list] within a reach already settled (see InventoryService.holdingsWithin). */
  async listWithin(tenantId: string, reach: Reach, query: HandoutListQuery): Promise<HandoutList> {
    if (Number(Boolean(query.studentId)) + Number(Boolean(query.staffId)) !== 1) {
      throw new BadRequestException('Name one holder: studentId or staffId.');
    }
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, null];
      const student = Boolean(query.studentId);
      const { rows: found } = await client.query<{ id: string; name: string; label: string | null }>(
        student
          ? `SELECT st.id, st.full_name AS name,
                    nullif(btrim(coalesce(c.name, '') || ' ' || coalesce(sec.name, '')), '') AS label
               FROM student st
               LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
               LEFT JOIN class c ON c.tenant_id = sec.tenant_id AND c.id = sec.class_id
              WHERE st.id = $4 AND ${CAMPUS('st')}`
          : `SELECT sf.id, sf.full_name AS name, sf.employee_no AS label
               FROM staff sf WHERE sf.id = $4 AND ${CAMPUS('sf')}`,
        [...args, query.studentId ?? query.staffId],
      );
      const holder = found[0];
      if (!holder) throw new NotFoundException(`No such ${student ? 'pupil' : 'member of staff'} here.`);
      const { rows } = await client.query<HandoutRow>(
        `${HANDOUT_SELECT}
          WHERE ${CAMPUS('h')} AND h.${student ? 'student_id' : 'staff_id'} = $4
          ORDER BY h.handed_on DESC, h.id DESC`,
        [...args, holder.id],
      );
      return {
        holder: { kind: student ? 'student' : 'staff', id: holder.id, name: holder.name, label: holder.label },
        items: rows.map(handoutOf),
      };
    });
  }

  /** Checks a section is one the kit covers; returns its name. Nothing to check for a staff kit. */
  private async sectionOf(client: PoolClient, kit: Kit, sectionId: string | undefined): Promise<string | null> {
    if (!sectionId || kit.forKind === 'staff') return null;
    const { rows } = await client.query<{ name: string; class_id: string }>(
      'SELECT name, class_id FROM section WHERE id = $1',
      [sectionId],
    );
    const covered = rows[0] && rows[0].class_id === kit.classId && (!kit.sectionId || kit.sectionId === sectionId);
    if (!covered) throw new BadRequestException('That section is not one this kit covers.');
    return (rows[0] as { name: string }).name;
  }

  /** The people a kit is for: a class kit's pupils now in the section (or sections), or the staff with its designation. */
  private async peopleOf(client: PoolClient, kit: Kit, sectionId: string | undefined): Promise<Person[]> {
    if (kit.forKind === 'staff') {
      const { rows } = await client.query<{ id: string; name: string; label: string | null }>(
        `SELECT id, full_name AS name, employee_no AS label
           FROM staff
          WHERE branch_id = $1 AND left_on IS NULL AND lower(btrim(designation)) = lower(btrim($2::text))
          ORDER BY full_name, id`,
        [kit.branchId, kit.designation],
      );
      return rows.map((r) => ({ kind: 'staff', id: r.id, name: r.name, label: r.label, sectionName: null }));
    }
    const { rows } = await client.query<{ id: string; name: string; section_name: string }>(
      `SELECT st.id, st.full_name AS name, sec.name AS section_name
         FROM student st
         JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
        WHERE st.branch_id = $1 AND st.status = 'enrolled' AND sec.class_id = $2
          AND ($3::uuid IS NULL OR sec.id = $3::uuid) AND ($4::uuid IS NULL OR sec.id = $4::uuid)
        ORDER BY sec.name, st.full_name, st.id`,
      [kit.branchId, kit.classId, kit.sectionId, sectionId ?? null],
    );
    return rows.map((r) => ({
      kind: 'student',
      id: r.id,
      name: r.name,
      label: `${kit.className ?? ''} ${r.section_name}`.trim(),
      sectionName: r.section_name,
    }));
  }

  private async buildSheet(
    client: PoolClient,
    kit: Kit,
    sectionId: string | undefined,
  ): Promise<{ lines: SheetLine[]; rows: SheetRow[] }> {
    const people = await this.peopleOf(client, kit, sectionId);
    const { rows: handed } = await client.query<{
      kit_line_id: string;
      student_id: string | null;
      staff_id: string | null;
      qty: number;
      collected_by: Collector;
      collected_by_name: string | null;
      handed_on: string;
      billed_paise: string | null;
      invoice_number: string | null;
    }>(
      `SELECT h.kit_line_id, h.student_id, h.staff_id, h.qty, h.collected_by, h.collected_by_name,
              to_char(h.handed_on, 'YYYY-MM-DD') AS handed_on,
              ch.amount_paise AS billed_paise, inv.number AS invoice_number
         FROM kit_handout h
         LEFT JOIN kit_handout_charge ch ON ch.tenant_id = h.tenant_id AND ch.kit_handout_id = h.id AND ch.state = 'billed'
         LEFT JOIN invoice inv ON inv.tenant_id = ch.tenant_id AND inv.id = ch.invoice_id
        WHERE h.kit_id = $1 AND h.state = 'handed'
        ORDER BY h.handed_on, h.created_at, h.id`,
      [kit.id],
    );
    const byPerson = new Map<string, typeof handed>();
    for (const h of handed) {
      const key = `${h.student_id ?? h.staff_id}`;
      byPerson.set(key, [...(byPerson.get(key) ?? []), h]);
    }
    const { rows: stock } = await client.query<{ id: string; on_hand: number }>(
      `SELECT i.id, i.on_hand FROM inventory_item i WHERE i.id = ANY($1::uuid[])`,
      [kit.lines.map((l) => l.itemId)],
    );
    const onHand = new Map(stock.map((s) => [s.id, s.on_hand]));

    const rows: SheetRow[] = people.map((p) => {
      const mine = byPerson.get(p.id) ?? [];
      const cells: SheetCell[] = kit.lines.map((l) => {
        const lineRows = mine.filter((h) => h.kit_line_id === l.id);
        const last = lineRows[lineRows.length - 1];
        const handedQty = lineRows.reduce((n, h) => n + h.qty, 0);
        const billed = lineRows.filter((h) => h.billed_paise !== null);
        return {
          kitLineId: l.id,
          entitledQty: l.qty,
          handedQty,
          pendingQty: Math.max(0, l.qty - handedQty),
          lastCollectedBy: last?.collected_by ?? null,
          lastCollectorName: last ? (last.collected_by_name ?? 'self') : null,
          lastHandedOn: last?.handed_on ?? null,
          billedPaise: billed.reduce((n, h) => n + Number(h.billed_paise), 0),
          invoiceNumber: billed[billed.length - 1]?.invoice_number ?? null,
        };
      });
      return {
        holder: { kind: p.kind, id: p.id, name: p.name, label: p.label },
        sectionName: p.sectionName,
        cells,
        complete: cells.every((c) => c.pendingQty === 0),
      };
    });
    const lines: SheetLine[] = kit.lines.map((l) => {
      const cells = rows.map((r) => r.cells.find((c) => c.kitLineId === l.id) as SheetCell);
      const pendingTotal = cells.reduce((n, c) => n + c.pendingQty, 0);
      const stocked = onHand.get(l.itemId) ?? 0;
      return {
        kitLineId: l.id,
        itemId: l.itemId,
        itemName: l.itemName,
        unit: l.unit,
        itemKind: l.itemKind,
        qty: l.qty,
        charged: l.charged,
        handedTotal: cells.reduce((n, c) => n + c.handedQty, 0),
        pendingTotal,
        onHand: stocked,
        short: pendingTotal > stocked,
      };
    });
    return { lines, rows };
  }

  // ------------------------------------------------------- handing out

  async handOut(tenantId: string, userId: string, kitId: string, body: HandOut): Promise<HandoutResult> {
    if (Number(Boolean(body.studentId)) + Number(Boolean(body.staffId)) !== 1) {
      throw new BadRequestException('Name one person: studentId or staffId.');
    }
    const kit = await this.kitFor(tenantId, userId, kitId);
    await this.mayWriteAt(tenantId, userId, kit.branchId);
    const today = this.inventory.today();
    const handedOn = handedOnOf(body.handedOn, today);
    const personId = (body.studentId ?? body.staffId) as string;
    const label = actorLabel();

    // A retry answers from what is on file before anything is touched, and writes
    // nothing - so, like InventoryService.issue, it does not go through mutate().
    const early = await this.db.withTenant(tenantId, (client) =>
      this.replayOf(client, kit, personId, body.idempotencyKey, body.lines),
    );
    if (early) return early;

    try {
      return await this.handOutNow(tenantId, userId, label, kit, personId, handedOn, today, body);
    } catch (error) {
      if (error instanceof Replayed) return error.result;
      throw error;
    }
  }

  private async handOutNow(
    tenantId: string,
    userId: string,
    label: string,
    kit: Kit,
    personId: string,
    handedOn: string,
    today: string,
    body: HandOut,
  ): Promise<HandoutResult> {
    return this.db.mutate(async (client, audit) => {
      // Two taps on one pupil take turns; the second sees what the first did.
      await lockPerson(client, kit.id, personId);
      const earlier = await this.replayOf(client, kit, personId, body.idempotencyKey, body.lines);
      // The other tap won: undo this transaction (it wrote nothing) and answer as a replay.
      if (earlier) throw new Replayed(earlier);

      const live = (await this.loadKit(client, kit.id)) as Kit;
      if (!live.active) throw new ConflictException(`${live.name} is switched off, so nothing can be handed out from it.`);
      const person = await this.personOf(client, live, body);
      const collected = await this.collectorOf(client, person, body);
      const result = await this.core(client, audit, tenantId, userId, label, live, person, collected, {
        lines: body.lines,
        handedOn,
        note: clean(body.note),
        partial: body.partial === true,
        key: body.idempotencyKey.trim(),
        today,
        strict: true,
      });
      if (result.status === 'already_had') {
        throw new ConflictException(`${person.name} already has everything in ${live.name}.`);
      }
      if (result.status === 'short') {
        throw new ShortStock(shortSentence(person, result.short), result.short);
      }
      return result;
    });
  }

  async handOutBulk(tenantId: string, userId: string, kitId: string, body: HandOutBulk): Promise<BulkHandoutResult> {
    const kit = await this.kitFor(tenantId, userId, kitId);
    await this.mayWriteAt(tenantId, userId, kit.branchId);
    if (kit.forKind !== 'class') throw new BadRequestException('A staff kit is handed out one member of staff at a time.');
    const today = this.inventory.today();
    const handedOn = handedOnOf(body.handedOn, today);
    const label = actorLabel();
    const by = body.collectedBy ?? 'self';
    const name = clean(body.collectedByName);
    if (by === 'other' && !name) throw new BadRequestException('Say who collected them (collectedByName).');
    const collected: Collected = {
      by,
      guardianUserId: null,
      name: by === 'other' ? name : null,
      relationship: null,
    };

    return this.db.mutate(async (client, audit) => {
      const live = (await this.loadKit(client, kit.id)) as Kit;
      if (!live.active) throw new ConflictException(`${live.name} is switched off, so nothing can be handed out from it.`);
      const sectionName = await this.sectionOf(client, live, body.sectionId);
      let people = await this.peopleOf(client, live, body.sectionId);
      if (body.studentIds) {
        const wanted = new Set(body.studentIds);
        people = people.filter((p) => wanted.has(p.id));
        if (people.length !== wanted.size) {
          throw new BadRequestException('Some of those pupils are not enrolled in that section.');
        }
      }

      const results: HandoutResult[] = [];
      for (const person of people) {
        await lockPerson(client, live.id, person.id);
        await client.query('SAVEPOINT kit_handout_person');
        // A pupil who is rolled back must leave no audit trail behind them.
        const events: Parameters<AuditRecorder>[0][] = [];
        try {
          const done = await this.core(client, (e) => events.push(e), tenantId, userId, label, live, person, collected, {
            lines: body.lines,
            handedOn,
            note: clean(body.note),
            partial: body.partial === true,
            key: `${body.idempotencyKey.trim()}:${person.id}`,
            today,
            strict: false,
          });
          await client.query('RELEASE SAVEPOINT kit_handout_person');
          events.forEach((e) => audit(e));
          results.push(done);
        } catch (error) {
          await client.query('ROLLBACK TO SAVEPOINT kit_handout_person');
          if (!(error instanceof ShortStock)) throw error;
          results.push({ status: 'short', replayed: false, holder: holderOf(person), handouts: [], short: error.lines, summary: error.message });
        }
      }

      const count = (s: string) => results.filter((r) => r.status === s).length;
      const done = count('done');
      const short = count('short');
      const had = count('already_had');
      // One line for the run, so a run that moved nothing is still on record.
      audit({
        action: 'inventory.kit_handout_run',
        entityType: 'inventory_kit',
        entityId: live.id,
        branchId: live.branchId,
        summary:
          `${kitLabel(live)}${sectionName ? `, ${sectionName}` : ''}: handed out to ${done} of ${people.length} ` +
          `(${short} short of stock, ${had} already had it)`,
        after: { done, short, alreadyHad: had, collectedBy: by, collectedByName: collected.name, partial: body.partial === true },
      });
      return { results, doneCount: done, shortCount: short, alreadyHadCount: had };
    });
  }

  /**
   * One person's hand-out, inside the caller's transaction. Writes the issues
   * (stock moves there), the kit_handout rows and one audit event, or throws and
   * leaves the caller to roll back to its own savepoint.
   */
  private async core(
    client: PoolClient,
    audit: AuditRecorder,
    tenantId: string,
    userId: string,
    label: string,
    kit: Kit,
    person: Person,
    collected: Collected,
    opts: {
      lines: HandoutLineInput[] | undefined;
      handedOn: string;
      note: string | null;
      partial: boolean;
      key: string;
      today: string;
      /** A single hand-out refuses more than pending; a bulk run clamps to it and skips what is held. */
      strict: boolean;
    },
  ): Promise<HandoutResult> {
    const earlier = await this.replayOf(client, kit, person.id, opts.key, opts.lines);
    if (earlier) return earlier;

    // What is owed to this person, line by line.
    const { rows: had } = await client.query<{ kit_line_id: string; n: string }>(
      `SELECT kit_line_id, sum(qty) AS n FROM kit_handout
        WHERE kit_id = $1 AND (student_id = $2 OR staff_id = $2) AND state = 'handed'
        GROUP BY kit_line_id`,
      [kit.id, person.id],
    );
    const held = new Map(had.map((r) => [r.kit_line_id, Number(r.n)]));
    const pendingOf = (line: KitLine) => Math.max(0, line.qty - (held.get(line.id) ?? 0));

    const wanted: { line: KitLine; qty: number }[] = [];
    if (opts.lines) {
      const seen = new Set<string>();
      for (const input of opts.lines) {
        const line = kit.lines.find((l) => l.id === input.kitLineId);
        if (!line) throw new BadRequestException('That line is not on this kit.');
        if (seen.has(line.id)) throw new BadRequestException(`${line.itemName} is listed twice.`);
        seen.add(line.id);
        const pending = pendingOf(line);
        const qty = input.qty ?? pending;
        if (opts.strict) {
          if (pending === 0) throw new ConflictException(`${person.name} already has all ${line.qty} ${line.itemName}.`);
          if (qty > pending) {
            throw new ConflictException(`Only ${pending} ${line.itemName} ${pending === 1 ? 'is' : 'are'} still owed to ${person.name}.`);
          }
        }
        const give = Math.min(qty, pending);
        if (give > 0) wanted.push({ line, qty: give });
      }
    } else {
      for (const line of kit.lines) {
        const pending = pendingOf(line);
        if (pending > 0) wanted.push({ line, qty: pending });
      }
    }
    if (!wanted.length) {
      return { status: 'already_had', replayed: false, holder: holderOf(person), handouts: [], short: [], summary: null };
    }

    // Look at the shelf before touching it. Locking in item order keeps two runs
    // from waiting on each other; the issue then takes the units under the same lock.
    const { rows: shelf } = await client.query<{ id: string; on_hand: number; active: boolean }>(
      'SELECT id, on_hand, active FROM inventory_item WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [wanted.map((w) => w.line.itemId)],
    );
    const available = new Map(shelf.map((s) => [s.id, s.active ? s.on_hand : 0]));
    const short: ShortLine[] = [];
    const give: { line: KitLine; qty: number }[] = [];
    for (const w of wanted) {
      const have = available.get(w.line.itemId) ?? 0;
      const can = Math.min(w.qty, have);
      if (can < w.qty) {
        short.push({ kitLineId: w.line.id, itemName: w.line.itemName, wanted: w.qty, available: have, handed: opts.partial ? can : 0 });
      }
      if (can > 0 && (opts.partial || can === w.qty)) give.push({ line: w.line, qty: can });
    }
    if (short.length && !opts.partial) throw new ShortStock(shortSentence(person, short), short);
    if (!give.length) {
      return { status: 'short', replayed: false, holder: holderOf(person), handouts: [], short, summary: null };
    }

    // Returnables come back: the kit's due day is the end of its academic year
    // (terms carry no dates yet), or today if that has passed.
    const dueOn = dueDayFor(kit.academicYear, opts.today);
    const ids: string[] = [];
    const charges: KitChargeInput[] = [];
    for (const { line, qty } of give) {
      const issue = await this.inventory.issue(
        tenantId,
        userId,
        {
          itemId: line.itemId,
          qty,
          ...(person.kind === 'student' ? { studentId: person.id } : { staffId: person.id }),
          ...(line.itemKind === 'returnable' ? { dueOn } : {}),
          note: (opts.note ? `${kit.name}: ${opts.note}` : kit.name).slice(0, 500),
          idempotencyKey: `${opts.key}:${line.id}`,
        },
        { client, audit },
      );
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO kit_handout
           (tenant_id, branch_id, kit_id, kit_line_id, student_id, staff_id, qty, inventory_issue_id,
            collected_by, guardian_user_id, collected_by_name, collected_relationship,
            handed_on, handed_by, handed_by_label, note, idempotency_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id`,
        [
          tenantId,
          kit.branchId,
          kit.id,
          line.id,
          person.kind === 'student' ? person.id : null,
          person.kind === 'staff' ? person.id : null,
          qty,
          issue.value.id,
          collected.by,
          collected.guardianUserId,
          collected.name,
          collected.relationship,
          opts.handedOn,
          userId,
          label,
          opts.note,
          opts.key,
        ],
      );
      const handoutId = (rows[0] as { id: string }).id;
      ids.push(handoutId);
      // A pupil owes the school for a charged line; staff are never charged.
      if (person.kind === 'student' && line.charged && line.pricePaise) {
        charges.push({ handoutId, itemName: line.itemName, qty, unitPricePaise: line.pricePaise });
      }
    }

    // The fee due, in the same transaction (and, in a bulk run, the same savepoint).
    await billKitHandout(
      client,
      audit,
      {
        tenantId,
        branchId: kit.branchId,
        studentId: person.id,
        studentName: person.name,
        kitLabel: kitLabel(kit),
        academicYear: kit.academicYear,
        today: opts.today,
      },
      charges,
    );

    const handouts = await this.handoutsByIds(client, ids);
    const units = give.reduce((n, g) => n + g.qty, 0);
    const summary =
      `${kitLabel(kit)}: ${units} ${units === 1 ? 'item' : 'items'} to ${person.name}, ` +
      `collected by ${collectorPhrase(collected)}`;
    audit({
      action: 'inventory.kit_handed_out',
      entityType: 'kit_handout',
      entityId: ids[0],
      branchId: kit.branchId,
      summary: short.length ? `${summary} (${short.length} short of stock)` : summary,
      after: {
        kitId: kit.id,
        holder: { kind: person.kind, id: person.id, name: person.name },
        lines: give.map((g) => ({ item: g.line.itemName, qty: g.qty })),
        collectedBy: collected.by,
        collectedByName: collected.name,
        handedOn: opts.handedOn,
        short: short.map((s) => ({ item: s.itemName, wanted: s.wanted, available: s.available })),
      },
    });
    return {
      status: 'done',
      replayed: false,
      holder: holderOf(person),
      handouts,
      short: short.filter((s) => s.handed < s.wanted),
      summary,
    };
  }

  /**
   * The same key again. The same person gets the original rows back (and no
   * stock moves); another person, or a line the first request did not carry, is
   * a different request and a 409. Lines the first request found short are not
   * rows, so a replay of a partial hand-out lists none as short.
   */
  private async replayOf(
    client: PoolClient,
    kit: Kit,
    personId: string,
    key: string,
    lines: HandoutLineInput[] | undefined,
  ): Promise<HandoutResult | undefined> {
    const { rows } = await client.query<HandoutRow>(`${HANDOUT_SELECT} WHERE h.idempotency_key = $1 ORDER BY h.created_at, h.id`, [
      key.trim(),
    ]);
    if (!rows.length) return undefined;
    const first = rows[0] as HandoutRow;
    const same =
      first.kit_id === kit.id &&
      (first.student_id ?? first.staff_id) === personId &&
      (lines ?? []).every((l) => rows.some((r) => r.kit_line_id === l.kitLineId));
    if (!same) throw new ConflictException('That idempotency key was already used for a different request.');
    const holder: HolderView = {
      kind: first.student_id ? 'student' : 'staff',
      id: first.student_id ?? first.staff_id,
      name: first.holder_name,
      label: first.holder_label,
    };
    return { status: 'done', replayed: true, holder, handouts: rows.map(handoutOf), short: [], summary: null };
  }

  /** The pupil or member of staff, checked against the kit: right campus, right class, still on the rolls. */
  private async personOf(client: PoolClient, kit: Kit, body: { studentId?: string; staffId?: string }): Promise<Person> {
    if (body.studentId) {
      if (kit.forKind !== 'class') throw new BadRequestException(`${kit.name} is for staff, not for pupils.`);
      const { rows } = await client.query<{
        full_name: string;
        status: string;
        class_id: string | null;
        section_id: string | null;
        section_name: string | null;
      }>(
        `SELECT st.full_name, st.status, sec.class_id, sec.id AS section_id, sec.name AS section_name
           FROM student st
           LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
          WHERE st.id = $1 AND st.branch_id = $2`,
        [body.studentId, kit.branchId],
      );
      const s = rows[0];
      if (!s) throw new NotFoundException('No such pupil at this campus.');
      if (s.status !== 'enrolled') throw new BadRequestException(`${s.full_name} is not enrolled, so is not given a kit.`);
      if (s.class_id !== kit.classId) throw new BadRequestException(`${s.full_name} is not in ${kit.className}.`);
      if (kit.sectionId && s.section_id !== kit.sectionId) {
        throw new BadRequestException(`${s.full_name} is not in ${kit.className} ${kit.sectionName}.`);
      }
      return {
        kind: 'student',
        id: body.studentId,
        name: s.full_name,
        label: `${kit.className ?? ''} ${s.section_name ?? ''}`.trim(),
        sectionName: s.section_name,
      };
    }
    if (kit.forKind !== 'staff') throw new BadRequestException(`${kit.name} is for pupils, not for staff.`);
    const { rows } = await client.query<{ full_name: string; employee_no: string; designation: string | null; left_on: string | null }>(
      'SELECT full_name, employee_no, designation, left_on FROM staff WHERE id = $1 AND branch_id = $2',
      [body.staffId, kit.branchId],
    );
    const m = rows[0];
    if (!m) throw new NotFoundException('No such member of staff at this campus.');
    if (m.left_on) throw new BadRequestException(`${m.full_name} has left, so is not given a kit.`);
    if ((m.designation ?? '').trim().toLowerCase() !== (kit.designation ?? '').trim().toLowerCase()) {
      throw new BadRequestException(`${m.full_name} is not a ${kit.designation}.`);
    }
    return { kind: 'staff', id: body.staffId as string, name: m.full_name, label: m.employee_no, sectionName: null };
  }

  /** Who collected: the person, one of the pupil's own guardians, or someone named. */
  private async collectorOf(client: PoolClient, person: Person, body: HandOut): Promise<Collected> {
    const name = clean(body.collectedByName);
    if (body.collectedBy !== 'guardian' && body.guardianId) {
      throw new BadRequestException('guardianId only goes with collectedBy "guardian".');
    }
    if (body.collectedBy === 'self') return { by: 'self', guardianUserId: null, name: null, relationship: null };
    if (body.collectedBy === 'other') {
      if (!name) throw new BadRequestException('Say who collected them (collectedByName).');
      return { by: 'other', guardianUserId: null, name, relationship: null };
    }
    if (person.kind !== 'student') throw new BadRequestException('Only a pupil has a guardian to collect for them.');
    if (!body.guardianId) throw new BadRequestException('Name the guardian who collected them (guardianId).');
    const { rows } = await client.query<{ full_name: string; relationship: string }>(
      `SELECT u.full_name, g.relationship
         FROM student_guardian g
         JOIN app_user u ON u.tenant_id = g.tenant_id AND u.id = g.user_id
        WHERE g.student_id = $1 AND g.user_id = $2`,
      [person.id, body.guardianId],
    );
    if (!rows[0]) throw new BadRequestException(`That person is not one of ${person.name}'s guardians.`);
    return { by: 'guardian', guardianUserId: body.guardianId, name: rows[0].full_name, relationship: rows[0].relationship };
  }

  private async handoutsByIds(client: PoolClient, ids: string[]): Promise<HandoutView[]> {
    const { rows } = await client.query<HandoutRow>(`${HANDOUT_SELECT} WHERE h.id = ANY($1::uuid[]) ORDER BY h.created_at, h.id`, [ids]);
    return rows.map(handoutOf);
  }

  // -------------------------------------------------------------- undo

  /**
   * A hand-out recorded by mistake. The units go back to stock inside the same
   * transaction and the row stays, marked undone with who and why.
   *
   * A returnable's issue is closed as returned in full (what the S4-API-46
   * return does, done here because that method runs in a transaction of its own
   * and this must be one); a consumable's issue cannot be reopened, so its units
   * come back as a 'corrected' movement carrying the reason. Once any of a
   * returnable has come back, been lost or damaged, the hand-out is no longer a
   * mistake to undo and the rest goes through returns.
   */
  async undo(tenantId: string, userId: string, handoutId: string, body: UndoHandout): Promise<HandoutView> {
    const reason = clean(body.reason);
    if (!reason) throw new BadRequestException('Say why it is being undone.');
    const current = await this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<{ branch_id: string }>('SELECT branch_id FROM kit_handout WHERE id = $1', [handoutId]);
      return rows[0];
    });
    if (!current) throw new NotFoundException('No such hand-out at this school.');
    await this.mayWriteAt(tenantId, userId, current.branch_id);
    const label = actorLabel();
    const today = this.inventory.today();

    return this.db.mutate(async (client, audit) => {
      const { rows: locked } = await client.query<{ state: HandoutState; inventory_issue_id: string; qty: number }>(
        'SELECT state, inventory_issue_id, qty FROM kit_handout WHERE id = $1 FOR UPDATE',
        [handoutId],
      );
      const row = locked[0] as NonNullable<(typeof locked)[number]>;
      if (row.state === 'undone') throw new ConflictException('That hand-out has already been undone.');
      // The fee side first: a paid charge refuses the undo before any stock moves.
      await cancelKitCharge(client, audit, { handoutId, branchId: current.branch_id, userId, label, reason });

      const { rows: issues } = await client.query<{
        item_id: string;
        qty: number;
        due_on: string | null;
        returned_qty: number;
        lost_qty: number;
        damaged_qty: number;
      }>(
        `SELECT item_id, qty, due_on, returned_qty, lost_qty, damaged_qty FROM inventory_issue WHERE id = $1 FOR UPDATE`,
        [row.inventory_issue_id],
      );
      const issue = issues[0] as NonNullable<(typeof issues)[number]>;
      const returnable = issue.due_on !== null;
      const { rows: items } = await client.query<{ name: string; on_hand: number }>(
        'SELECT name, on_hand FROM inventory_item WHERE id = $1 FOR UPDATE',
        [issue.item_id],
      );
      const item = items[0] as NonNullable<(typeof items)[number]>;
      if (returnable && issue.returned_qty + issue.lost_qty + issue.damaged_qty > 0) {
        throw new ConflictException(
          `Some of the ${item.name} has already come back, been lost or been damaged, so this cannot be undone. Take the rest back through returns.`,
        );
      }

      if (returnable) {
        await client.query(
          `UPDATE inventory_issue SET returned_qty = qty, state = 'closed', closed_on = $2 WHERE id = $1`,
          [row.inventory_issue_id, today],
        );
        await client.query('UPDATE inventory_item SET on_hand = on_hand + $2, issued_out = issued_out - $2 WHERE id = $1', [
          issue.item_id,
          issue.qty,
        ]);
      } else {
        await client.query('UPDATE inventory_item SET on_hand = on_hand + $2 WHERE id = $1', [issue.item_id, issue.qty]);
      }
      await client.query(
        `INSERT INTO inventory_movement
           (tenant_id, branch_id, item_id, kind, qty, issue_id, reason, occurred_on, actor_user_id, actor_label)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          tenantId,
          current.branch_id,
          issue.item_id,
          returnable ? 'returned' : 'corrected',
          issue.qty,
          returnable ? row.inventory_issue_id : null,
          `Kit hand-out undone: ${reason}`.slice(0, 500),
          today,
          userId,
          label,
        ],
      );
      await client.query(
        `UPDATE kit_handout
            SET state = 'undone', undone_at = now(), undone_by = $2, undone_by_label = $3, undo_reason = $4
          WHERE id = $1`,
        [handoutId, userId, label, reason],
      );
      const [view] = await this.handoutsByIds(client, [handoutId]);
      const done = view as HandoutView;
      audit({
        action: 'inventory.kit_handout_undone',
        entityType: 'kit_handout',
        entityId: handoutId,
        branchId: current.branch_id,
        summary: `${done.kitName}: ${done.qty} ${done.itemName} to ${done.holder.name} taken back as handed out by mistake`,
        reason,
        before: { state: 'handed', onHand: item.on_hand },
        after: { state: 'undone', onHand: item.on_hand + issue.qty },
      });
      return done;
    });
  }
}

// ---------------------------------------------------------------- pure

function handoutOf(row: HandoutRow): HandoutView {
  return {
    id: row.id,
    branchId: row.branch_id,
    kitId: row.kit_id,
    kitName: row.kit_name,
    kitLineId: row.kit_line_id,
    itemId: row.item_id,
    itemName: row.item_name,
    unit: row.unit,
    itemKind: row.item_kind,
    qty: row.qty,
    holder: {
      kind: row.student_id ? 'student' : 'staff',
      id: row.student_id ?? row.staff_id,
      name: row.holder_name,
      label: row.holder_label,
    },
    collectedBy: row.collected_by,
    guardianId: row.guardian_user_id,
    collectedByName: row.collected_by_name,
    collectedRelationship: row.collected_relationship,
    handedOn: row.handed_on,
    handedBy: row.handed_by_label,
    note: row.note,
    state: row.state,
    issueId: row.inventory_issue_id,
    dueOn: row.due_on,
    undoneOn: row.undone_on,
    undoneBy: row.undone_by_label,
    undoReason: row.undo_reason,
    charge:
      row.charge_state && row.charge_invoice_id && row.charge_invoice_number
        ? {
            qty: Number(row.charge_qty),
            unitPricePaise: Number(row.charge_unit_paise),
            amountPaise: Number(row.charge_paise),
            state: row.charge_state,
            invoiceId: row.charge_invoice_id,
            invoiceNumber: row.charge_invoice_number,
          }
        : null,
  };
}

function holderOf(p: Person): HolderView {
  return { kind: p.kind, id: p.id, name: p.name, label: p.label };
}

function kitLabel(kit: Kit): string {
  return `${kit.className ?? kit.designation ?? ''} ${kit.name}`.trim();
}

function collectorPhrase(c: Collected): string {
  if (c.by === 'self') return 'the pupil or member of staff in person';
  if (c.by === 'guardian') return `their ${(c.relationship ?? 'guardian').toLowerCase()} ${c.name}`;
  return `${c.name} (someone else)`;
}

function shortSentence(person: Person, lines: ShortLine[]): string {
  const parts = lines.map((s) =>
    s.available === 0
      ? `No ${s.itemName} left on this campus (${s.wanted} needed)`
      : `Only ${s.available} ${s.itemName} left on this campus (${s.wanted} needed)`,
  );
  return `${parts.join('. ')}. Nothing was handed to ${person.name}.`;
}

/** The end of the kit's academic year, 31 March; today when that is already past. */
function dueDayFor(academicYear: string, today: string): string {
  const end = `${Number(academicYear.slice(0, 4)) + 1}-03-31`;
  return end < today ? today : end;
}

function handedOnOf(given: string | undefined, today: string): string {
  if (given === undefined) return today;
  const parsed = new Date(`${given}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(given) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== given) {
    throw new BadRequestException('handedOn is not a day on the calendar.');
  }
  if (given > today) throw new BadRequestException('Something cannot be handed out on a day that has not come.');
  return given;
}

async function lockPerson(client: PoolClient, kitId: string, personId: string): Promise<void> {
  if (!UUID.test(personId)) return;
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`kit-handout:${kitId}:${personId}`]);
}

function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function actorLabel(): string {
  const context = currentContext();
  const label = context?.actorLabel ?? context?.userId;
  if (!label) throw new ForbiddenException('Not permitted.');
  return label;
}
