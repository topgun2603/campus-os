import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import type { AuditRecorder } from '../database/audit';
import { ScopeService } from '../authz/scope.service';
import { academicYearOf } from '../platform/rollover';
import type { ItemKind } from './inventory.dto';
import type {
  CopyKit,
  CreateKit,
  EntitlementQuery,
  Entitlements,
  KitKind,
  KitLineInput,
  KitLineView,
  KitList,
  KitListQuery,
  KitView,
  UpdateKit,
} from './kits.dto';

const NOT_AT_CAMPUS = 'Not permitted at this campus.';

export interface Reach {
  readonly everyone: boolean;
  readonly branchIds: readonly string[];
}

interface KitRow {
  id: string;
  branch_id: string;
  name: string;
  academic_year: string;
  for_kind: KitKind;
  class_id: string | null;
  class_name: string | null;
  section_id: string | null;
  section_name: string | null;
  designation: string | null;
  term_id: string | null;
  term_name: string | null;
  active: boolean;
  note: string | null;
}

interface LineRow {
  id: string;
  kit_id: string;
  item_id: string;
  item_name: string;
  unit: string;
  item_kind: ItemKind;
  qty: number;
  charged: boolean;
  price_paise: number | null;
  ordinal: number;
}

/** A line as the service holds it once checked: what is stored, in order. */
interface CleanLine {
  itemId: string;
  qty: number;
  charged: boolean;
  pricePaise: number | null;
}

const KIT_SELECT = `
  SELECT k.id, k.branch_id, k.name, k.academic_year, k.for_kind, k.class_id, c.name AS class_name,
         k.section_id, s.name AS section_name, k.designation, k.term_id, t.name AS term_name,
         k.active, k.note
    FROM inventory_kit k
    LEFT JOIN class c ON c.tenant_id = k.tenant_id AND c.id = k.class_id
    LEFT JOIN section s ON s.tenant_id = k.tenant_id AND s.id = k.section_id
    LEFT JOIN academic_term t ON t.tenant_id = k.tenant_id AND t.id = k.term_id`;

// Class kits in class order, then staff kits by designation; the whole year's kit
// before a term's, terms in the year's order.
const KIT_ORDER = `ORDER BY k.academic_year DESC, c.ordinal NULLS LAST, lower(k.designation), s.name NULLS FIRST,
  t.ordinal NULLS FIRST, lower(k.name), k.id`;

const CAMPUS = (alias: string) =>
  `($1::boolean OR ${alias}.branch_id = ANY($2::uuid[])) AND ($3::uuid IS NULL OR ${alias}.branch_id = $3::uuid)`;

/**
 * Kits (S4-API-85, ADR-0029): what each standard, section and kind of staff
 * member is given each year, as named packages of stock items.
 *
 * **A kit is a definition.** It moves no stock, records no hand-out and makes no
 * fee: S4-API-86 hands kits out and S4-API-87 turns a charged line into a fee
 * due. The price on a charged line is the school's own, typed by them.
 *
 * **A class has several kits in a year**, each with a name and perhaps a term,
 * and a pupil is entitled to every active one of their class, plus any set for
 * their section alone. Who is entitled to what is derived, never stored per
 * person, so a pupil who changes section changes entitlement with it.
 *
 * **Who does what is a cell and a reach**, as for the rest of inventory: the
 * `inventory` module decides the level (R reads, W writes kits), and a write
 * needs a grant that reaches the kit's whole campus.
 *
 * Every write is audited in its own transaction, so a failed audit write takes
 * the change with it.
 */
@Injectable()
export class KitsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
  ) {}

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

  // -------------------------------------------------------------- reads

  async list(tenantId: string, userId: string, query: KitListQuery): Promise<KitList> {
    const reach = await this.reachOf(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<KitRow>(
        `${KIT_SELECT}
          WHERE ${CAMPUS('k')}
            AND ($4::boolean OR k.active)
            AND ($5::text IS NULL OR k.academic_year = $5)
            AND ($6::uuid IS NULL OR k.class_id = $6)
            AND ($7::text IS NULL OR k.for_kind = $7)
            AND ($8::text IS NULL OR lower(k.designation) = lower($8))
          ${KIT_ORDER}`,
        [
          reach.everyone,
          reach.branchIds,
          query.branchId ?? null,
          query.includeInactive === true,
          query.academicYear ?? null,
          query.classId ?? null,
          query.forKind ?? null,
          clean(query.designation),
        ],
      );
      return { items: await this.withLines(client, rows) };
    });
  }

  async entitlements(tenantId: string, userId: string, query: EntitlementQuery): Promise<Entitlements> {
    return this.entitlementsWithin(tenantId, await this.reachOf(tenantId, userId), query);
  }

  /** [entitlements] within a reach already settled (see InventoryService.holdingsWithin). */
  async entitlementsWithin(tenantId: string, reach: Reach, query: EntitlementQuery): Promise<Entitlements> {
    if (Number(Boolean(query.studentId)) + Number(Boolean(query.staffId)) !== 1) {
      throw new BadRequestException('Name one holder: studentId or staffId.');
    }
    return this.db.withTenant(tenantId, async (client) => {
      const args = [reach.everyone, reach.branchIds, query.branchId ?? null];
      if (query.studentId) {
        const { rows } = await client.query<{
          id: string;
          name: string;
          label: string | null;
          branch_id: string;
          section_id: string | null;
          class_id: string | null;
          academic_year: string | null;
        }>(
          `SELECT st.id, st.full_name AS name, st.branch_id, st.section_id, sec.class_id, k.academic_year,
                  nullif(btrim(coalesce(k.name, '') || ' ' || coalesce(sec.name, '')), '') AS label
             FROM student st
             LEFT JOIN section sec ON sec.tenant_id = st.tenant_id AND sec.id = st.section_id
             LEFT JOIN class k ON k.tenant_id = sec.tenant_id AND k.id = sec.class_id
            WHERE st.id = $4 AND ${CAMPUS('st')}`,
          [...args, query.studentId],
        );
        const pupil = rows[0];
        if (!pupil) throw new NotFoundException('No such pupil here.');
        const kits = pupil.class_id
          ? await client.query<KitRow>(
              `${KIT_SELECT}
                WHERE k.active AND k.for_kind = 'class' AND k.class_id = $1
                  AND (k.section_id IS NULL OR k.section_id = $2)
                ${KIT_ORDER}`,
              [pupil.class_id, pupil.section_id],
            )
          : { rows: [] as KitRow[] };
        return {
          holder: { kind: 'student' as const, id: pupil.id, name: pupil.name, label: pupil.label, designation: null },
          academicYear: pupil.academic_year,
          kits: await this.withLines(client, kits.rows),
        };
      }

      const { rows } = await client.query<{
        id: string;
        name: string;
        label: string | null;
        branch_id: string;
        designation: string | null;
      }>(
        `SELECT sf.id, sf.full_name AS name, sf.employee_no AS label, sf.branch_id, sf.designation
           FROM staff sf WHERE sf.id = $4 AND ${CAMPUS('sf')}`,
        [...args, query.staffId],
      );
      const member = rows[0];
      if (!member) throw new NotFoundException('No such member of staff here.');
      const year = query.academicYear ?? academicYearOf(new Date());
      const designation = clean(member.designation);
      const kits = designation
        ? await client.query<KitRow>(
            `${KIT_SELECT}
              WHERE k.active AND k.for_kind = 'staff' AND k.branch_id = $1 AND k.academic_year = $2
                AND lower(btrim(k.designation)) = lower($3)
              ${KIT_ORDER}`,
            [member.branch_id, year, designation],
          )
        : { rows: [] as KitRow[] };
      return {
        holder: { kind: 'staff' as const, id: member.id, name: member.name, label: member.label, designation },
        academicYear: year,
        kits: await this.withLines(client, kits.rows),
      };
    });
  }

  // ------------------------------------------------------------- writes

  async create(tenantId: string, userId: string, body: CreateKit): Promise<KitView> {
    const name = body.name.trim();
    if (!name) throw new BadRequestException('A kit needs a name.');
    await this.mayWriteAt(tenantId, userId, body.branchId);

    return this.mutateUnique(async (client, audit) => {
      const target = await this.checkTarget(client, body.branchId, body.academicYear, body);
      const lines = body.lines ? cleanLines(body.lines) : [];
      if (lines.length) await this.checkItems(client, body.branchId, lines, new Set());
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO inventory_kit
           (tenant_id, branch_id, name, academic_year, for_kind, class_id, section_id, designation, term_id, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          tenantId,
          body.branchId,
          name,
          body.academicYear,
          body.forKind,
          target.classId,
          target.sectionId,
          target.designation,
          target.termId,
          clean(body.note),
        ],
      );
      const kitId = (rows[0] as { id: string }).id;
      if (lines.length) await this.writeLines(client, tenantId, body.branchId, kitId, lines);
      const kit = await this.kitWithin(client, kitId);
      audit({
        action: 'inventory.kit_added',
        entityType: 'inventory_kit',
        entityId: kit.id,
        branchId: kit.branchId,
        summary: `${kit.name} was added as a kit for ${describeTarget(kit)}, ${kit.academicYear}, with ${kit.lineCount} line${kit.lineCount === 1 ? '' : 's'}`,
        after: pickKit(kit),
      });
      return kit;
    });
  }

  async update(tenantId: string, userId: string, kitId: string, body: UpdateKit): Promise<KitView> {
    const current = await this.kitById(tenantId, kitId);
    if (!current) throw new NotFoundException('No such kit at this school.');
    await this.mayWriteAt(tenantId, userId, current.branchId);

    const name = body.name === undefined ? current.name : body.name.trim();
    if (!name) throw new BadRequestException('A kit needs a name.');
    const next = {
      name,
      termId: body.termId === undefined ? current.termId : body.termId,
      note: body.note === undefined ? current.note : clean(body.note),
      active: body.active ?? current.active,
    };
    if (
      next.name === current.name &&
      next.termId === current.termId &&
      next.note === current.note &&
      next.active === current.active
    ) {
      return current; // Saving what is there writes nothing and records nothing.
    }

    return this.mutateUnique(async (client, audit) => {
      if (next.termId !== current.termId) await this.checkTerm(client, current.branchId, current.academicYear, next.termId);
      await client.query(`UPDATE inventory_kit SET name = $2, term_id = $3, note = $4, active = $5 WHERE id = $1`, [
        kitId,
        next.name,
        next.termId,
        next.note,
        next.active,
      ]);
      const kit = await this.kitWithin(client, kitId);
      const stateChange =
        next.active === current.active ? '' : next.active ? ' and was switched back on' : ' and was switched off';
      audit({
        action: 'inventory.kit_changed',
        entityType: 'inventory_kit',
        entityId: kit.id,
        branchId: kit.branchId,
        summary: `${kit.name} was changed${stateChange}`,
        before: pickKit(current),
        after: pickKit(kit),
      });
      return kit;
    });
  }

  async setLines(tenantId: string, userId: string, kitId: string, input: KitLineInput[]): Promise<KitView> {
    const current = await this.kitById(tenantId, kitId);
    if (!current) throw new NotFoundException('No such kit at this school.');
    await this.mayWriteAt(tenantId, userId, current.branchId);
    const lines = cleanLines(input);

    const same =
      JSON.stringify(lines) ===
      JSON.stringify(current.lines.map((l) => ({ itemId: l.itemId, qty: l.qty, charged: l.charged, pricePaise: l.pricePaise })));
    if (same) return current; // Saving what is there writes nothing and records nothing.

    return this.mutateUnique(async (client, audit) => {
      const keep = new Set(current.lines.map((l) => l.itemId));
      await this.checkItems(client, current.branchId, lines, keep);
      await this.writeLines(client, tenantId, current.branchId, kitId, lines);
      const kit = await this.kitWithin(client, kitId);
      audit({
        action: 'inventory.kit_lines_set',
        entityType: 'inventory_kit',
        entityId: kit.id,
        branchId: kit.branchId,
        summary: `${kit.name} now lists ${kit.lineCount} item${kit.lineCount === 1 ? '' : 's'}, replacing ${current.lineCount}`,
        before: { lines: current.lines.map(pickLine) },
        after: { lines: kit.lines.map(pickLine) },
      });
      return kit;
    });
  }

  async copy(tenantId: string, userId: string, kitId: string, body: CopyKit): Promise<KitView> {
    const source = await this.kitById(tenantId, kitId);
    if (!source) throw new NotFoundException('No such kit at this school.');
    await this.mayWriteAt(tenantId, userId, source.branchId);
    const name = body.name === undefined ? source.name : body.name.trim();
    if (!name) throw new BadRequestException('A kit needs a name.');

    return this.mutateUnique(async (client, audit) => {
      let classId: string | null = null;
      let sectionId: string | null = null;
      if (source.forKind === 'class') {
        // The class asked for, or the one of the same name at this campus in the new year.
        const { rows } = await client.query<{ id: string }>(
          body.classId
            ? `SELECT id FROM class WHERE id = $1 AND branch_id = $2 AND academic_year = $3 AND active`
            : `SELECT id FROM class WHERE branch_id = $2 AND academic_year = $3 AND active AND lower(btrim(name)) = lower(btrim($1))`,
          [body.classId ?? source.className, source.branchId, body.academicYear],
        );
        if (!rows[0]) {
          throw new BadRequestException(
            body.classId
              ? `That class is not a class of this campus in ${body.academicYear}.`
              : `There is no class called ${source.className} at this campus in ${body.academicYear} to copy onto. Add it, or name another class.`,
          );
        }
        classId = rows[0].id;
        if (source.sectionId) {
          // A section's own kit goes to the section of the same name in the target class.
          const found = await client.query<{ id: string }>(
            `SELECT id FROM section WHERE class_id = $1 AND lower(btrim(name)) = lower(btrim($2))`,
            [classId, source.sectionName],
          );
          if (!found.rows[0]) {
            throw new BadRequestException(
              `That class has no section ${source.sectionName} to copy this section’s kit onto.`,
            );
          }
          sectionId = found.rows[0].id;
        }
      } else if (body.classId) {
        throw new BadRequestException('A staff kit is copied by year only; leave the class out.');
      }

      // The same term by name in the new year, if the school has set it up; the whole year otherwise.
      let termId: string | null = null;
      if (source.termName) {
        const term = await client.query<{ id: string }>(
          `SELECT id FROM academic_term WHERE branch_id = $1 AND academic_year = $2 AND lower(btrim(name)) = lower(btrim($3))`,
          [source.branchId, body.academicYear, source.termName],
        );
        termId = term.rows[0]?.id ?? null;
      }

      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO inventory_kit
           (tenant_id, branch_id, name, academic_year, for_kind, class_id, section_id, designation, term_id, note)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id`,
        [
          tenantId,
          source.branchId,
          name,
          body.academicYear,
          source.forKind,
          classId,
          sectionId,
          source.designation,
          termId,
          source.note,
        ],
      );
      const copyId = (rows[0] as { id: string }).id;
      const lines = source.lines.map((l) => ({
        itemId: l.itemId,
        qty: l.qty,
        charged: l.charged,
        pricePaise: l.pricePaise,
      }));
      if (lines.length) await this.writeLines(client, tenantId, source.branchId, copyId, lines);
      const kit = await this.kitWithin(client, copyId);
      audit({
        action: 'inventory.kit_copied',
        entityType: 'inventory_kit',
        entityId: kit.id,
        branchId: kit.branchId,
        summary: `${source.name} (${source.academicYear}) was copied as ${kit.name} for ${describeTarget(kit)}, ${kit.academicYear}`,
        before: { copiedFrom: source.id, academicYear: source.academicYear },
        after: pickKit(kit),
      });
      return kit;
    });
  }

  // ----------------------------------------------------------- helpers

  /** Checks the class, section, designation and term fit together; returns what to store. */
  private async checkTarget(
    client: PoolClient,
    branchId: string,
    year: string,
    body: Pick<CreateKit, 'forKind' | 'classId' | 'sectionId' | 'designation' | 'termId'>,
  ): Promise<{ classId: string | null; sectionId: string | null; designation: string | null; termId: string | null }> {
    let classId: string | null = null;
    let sectionId: string | null = null;
    let designation: string | null = null;
    if (body.forKind === 'class') {
      if (!body.classId) throw new BadRequestException('A class kit needs a class.');
      if (body.designation) throw new BadRequestException('A class kit is for a class, not a designation.');
      const { rows } = await client.query<{ branch_id: string; academic_year: string; name: string; active: boolean }>(
        'SELECT branch_id, academic_year, name, active FROM class WHERE id = $1',
        [body.classId],
      );
      const klass = rows[0];
      if (!klass || klass.branch_id !== branchId) throw new BadRequestException('That class is not at this campus.');
      if (klass.academic_year !== year) {
        throw new BadRequestException(`${klass.name} is a class of ${klass.academic_year}, not ${year}.`);
      }
      // A retired class takes no new kit; one it already has stays, as history.
      if (!klass.active) throw new BadRequestException(`${klass.name} is no longer in use.`);
      classId = body.classId;
      if (body.sectionId) {
        const section = await client.query('SELECT 1 FROM section WHERE id = $1 AND class_id = $2', [
          body.sectionId,
          classId,
        ]);
        if (!section.rowCount) throw new BadRequestException(`That section is not a section of ${klass.name}.`);
        sectionId = body.sectionId;
      }
    } else {
      designation = clean(body.designation);
      if (!designation) throw new BadRequestException('A staff kit needs a designation.');
      if (body.classId || body.sectionId) throw new BadRequestException('A staff kit is for a designation, not a class.');
    }
    const termId = body.termId ?? null;
    await this.checkTerm(client, branchId, year, termId);
    return { classId, sectionId, designation, termId };
  }

  private async checkTerm(client: PoolClient, branchId: string, year: string, termId: string | null): Promise<void> {
    if (!termId) return;
    const { rows } = await client.query<{ branch_id: string; academic_year: string }>(
      'SELECT branch_id, academic_year FROM academic_term WHERE id = $1',
      [termId],
    );
    if (!rows[0] || rows[0].branch_id !== branchId || rows[0].academic_year !== year) {
      throw new BadRequestException(`That is not one of this campus’s terms for ${year}.`);
    }
  }

  /** Every item must be stocked at the kit's campus; one switched off may stay but not be newly added. */
  private async checkItems(client: PoolClient, branchId: string, lines: CleanLine[], keep: Set<string>): Promise<void> {
    const ids = lines.map((l) => l.itemId);
    const { rows } = await client.query<{ id: string; name: string; branch_id: string; active: boolean }>(
      'SELECT id, name, branch_id, active FROM inventory_item WHERE id = ANY($1::uuid[])',
      [ids],
    );
    const byId = new Map(rows.map((r) => [r.id, r]));
    for (const id of ids) {
      const item = byId.get(id);
      if (!item || item.branch_id !== branchId) {
        throw new BadRequestException(
          item
            ? `${item.name} is stocked at another campus; a kit can list only this campus’s items.`
            : 'One of the items is not stocked at this campus.',
        );
      }
      if (!item.active && !keep.has(id)) throw new BadRequestException(`${item.name} is out of use; it cannot be added to a kit.`);
    }
  }

  /** Makes the kit's lines exactly these: existing ones keep their id, gone ones are deleted. */
  private async writeLines(
    client: PoolClient,
    tenantId: string,
    branchId: string,
    kitId: string,
    lines: CleanLine[],
  ): Promise<void> {
    await client.query('DELETE FROM inventory_kit_line WHERE kit_id = $1 AND NOT (item_id = ANY($2::uuid[]))', [
      kitId,
      lines.map((l) => l.itemId),
    ]);
    for (const [index, line] of lines.entries()) {
      await client.query(
        `INSERT INTO inventory_kit_line (tenant_id, branch_id, kit_id, item_id, qty, charged, price_paise, ordinal)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (kit_id, item_id)
         DO UPDATE SET qty = EXCLUDED.qty, charged = EXCLUDED.charged,
                       price_paise = EXCLUDED.price_paise, ordinal = EXCLUDED.ordinal`,
        [tenantId, branchId, kitId, line.itemId, line.qty, line.charged, line.pricePaise, index + 1],
      );
    }
  }

  private async mutateUnique<T>(fn: (client: PoolClient, audit: AuditRecorder) => Promise<T>): Promise<T> {
    try {
      return await this.db.mutate(fn);
    } catch (error) {
      const e = error as { code?: string; constraint?: string } | undefined;
      if (e?.code === '23505' && e.constraint === 'inventory_kit_name_unique') {
        throw new ConflictException('That class or designation already has a kit with that name this year.');
      }
      throw error;
    }
  }

  private async kitById(tenantId: string, kitId: string): Promise<KitView | undefined> {
    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<KitRow>(`${KIT_SELECT} WHERE k.id = $1`, [kitId]);
      return rows[0] ? (await this.withLines(client, rows))[0] : undefined;
    });
  }

  private async kitWithin(client: PoolClient, kitId: string): Promise<KitView> {
    const { rows } = await client.query<KitRow>(`${KIT_SELECT} WHERE k.id = $1`, [kitId]);
    return (await this.withLines(client, rows))[0] as KitView;
  }

  private async withLines(client: PoolClient, kits: KitRow[]): Promise<KitView[]> {
    if (!kits.length) return [];
    const { rows } = await client.query<LineRow>(
      `SELECT l.id, l.kit_id, l.item_id, i.name AS item_name, i.unit, i.kind AS item_kind,
              l.qty, l.charged, l.price_paise, l.ordinal
         FROM inventory_kit_line l
         JOIN inventory_item i ON i.tenant_id = l.tenant_id AND i.id = l.item_id
        WHERE l.kit_id = ANY($1::uuid[])
        ORDER BY l.ordinal, l.id`,
      [kits.map((k) => k.id)],
    );
    const byKit = new Map<string, KitLineView[]>();
    for (const r of rows) {
      const list = byKit.get(r.kit_id) ?? [];
      list.push({
        id: r.id,
        itemId: r.item_id,
        itemName: r.item_name,
        unit: r.unit,
        itemKind: r.item_kind,
        qty: r.qty,
        charged: r.charged,
        pricePaise: r.price_paise,
        ordinal: r.ordinal,
      });
      byKit.set(r.kit_id, list);
    }
    return kits.map((k) => {
      const lines = byKit.get(k.id) ?? [];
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
        termId: k.term_id,
        termName: k.term_name,
        active: k.active,
        note: k.note,
        lines,
        lineCount: lines.length,
        chargedTotalPaise: lines.reduce((sum, l) => sum + (l.charged ? l.qty * (l.pricePaise ?? 0) : 0), 0),
      };
    });
  }
}

/** Checks each line's shape and that an item appears once; returns them in order. */
function cleanLines(input: KitLineInput[]): CleanLine[] {
  const seen = new Set<string>();
  return input.map((line) => {
    if (seen.has(line.itemId)) throw new BadRequestException('An item can appear in a kit only once.');
    seen.add(line.itemId);
    const charged = line.charged === true;
    const price = line.pricePaise ?? null;
    if (charged && price === null) throw new BadRequestException('A charged line needs the school’s price.');
    if (!charged && price !== null) throw new BadRequestException('A free line has no price; mark it charged to give one.');
    return { itemId: line.itemId, qty: line.qty, charged, pricePaise: price };
  });
}

function describeTarget(kit: KitView): string {
  if (kit.forKind === 'staff') return `staff, ${kit.designation}`;
  return kit.sectionName ? `${kit.className} ${kit.sectionName}` : `${kit.className}`;
}

function pickKit(kit: KitView) {
  return {
    name: kit.name,
    academicYear: kit.academicYear,
    forKind: kit.forKind,
    classId: kit.classId,
    sectionId: kit.sectionId,
    designation: kit.designation,
    termId: kit.termId,
    note: kit.note,
    active: kit.active,
    lineCount: kit.lineCount,
  };
}

function pickLine(line: KitLineView) {
  return { itemId: line.itemId, itemName: line.itemName, qty: line.qty, charged: line.charged, pricePaise: line.pricePaise };
}

function clean(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}
