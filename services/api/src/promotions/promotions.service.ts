import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../database/database.service';
import { PermissionService } from '../authz/permission.service';
import { ScopeService, placementWithin } from '../authz/scope.service';
import type { StudentScope } from '../authz/scope.service';
import { academicYearOf, nextYearOf } from '../platform/rollover';
import type {
  HoldReason,
  PromotionBoard,
  PromotionChildrenPage,
  PromotionChildrenQuery,
  PromotionClass,
  PromotionMoveBody,
  PromotionPlanBody,
  PromotionPreview,
  PromotionPreviewChild,
  PromotionResult,
} from './promotions.dto';

/** What an audit row says, in words, for a hold-back. */
const HOLD_WORDS: Record<HoldReason, string> = {
  fees_owing: 'Held back: fees owing',
  detained: 'Held back: detained',
  other: 'Held back by the school',
};

interface SectionRow {
  id: string;
  name: string;
  class_id: string;
  class_name: string;
  ordinal: number;
  academic_year: string;
  branch_id: string;
  branch_name: string;
  capacity: number | null;
  active: boolean;
  children: string;
}

const SECTIONS = `
  SELECT sec.id, sec.name, sec.capacity, sec.active, sec.branch_id,
         c.id AS class_id, c.name AS class_name, c.ordinal, c.academic_year,
         b.name AS branch_name,
         (SELECT count(*) FROM student st
           WHERE st.section_id = sec.id AND st.status = 'enrolled') AS children
    FROM section sec
    JOIN class c ON c.id = sec.class_id
    JOIN branch b ON b.id = c.branch_id`;

const within = (reach: StudentScope, row: Pick<SectionRow, 'id' | 'branch_id'>) =>
  placementWithin(reach, { branchId: row.branch_id, sectionId: row.id });

const labelOf = (row: Pick<SectionRow, 'class_name' | 'name'>) => `${row.class_name} ${row.name}`;

/**
 * Who moves, who stays and why: the arithmetic of a promotion, with no database.
 *
 * The preview and the move both come through here, so what a person is shown
 * and what is done are one calculation, and the fingerprint is taken from it.
 */
export function planPromotion(input: {
  children: readonly { id: string; section_id: string }[];
  mappings: readonly { fromSectionId: string; toSectionId: string }[];
  holdBack: readonly { studentId: string; reason: HoldReason }[];
}): {
  moving: { id: string; from: string; to: string }[];
  held: { id: string; from: string; reason: HoldReason }[];
  staying: { id: string; from: string }[];
  fingerprint: string;
} {
  const to = new Map(input.mappings.map((m) => [m.fromSectionId, m.toSectionId]));
  const hold = new Map(input.holdBack.map((h) => [h.studentId, h.reason]));
  const moving: { id: string; from: string; to: string }[] = [];
  const held: { id: string; from: string; reason: HoldReason }[] = [];
  const staying: { id: string; from: string }[] = [];
  for (const child of input.children) {
    const reason = hold.get(child.id);
    const target = to.get(child.section_id);
    if (reason) held.push({ id: child.id, from: child.section_id, reason });
    else if (target) moving.push({ id: child.id, from: child.section_id, to: target });
    else staying.push({ id: child.id, from: child.section_id });
  }
  const fingerprint = createHash('sha256')
    .update(
      moving
        .map((m) => `${m.id}:${m.from}:${m.to}`)
        .sort()
        .join('|'),
    )
    .digest('hex');
  return { moving, held, staying, fingerprint };
}

/**
 * Promoting a whole class (S4-WEB-46).
 *
 * A child belongs to the year of the section they sit in (0226, S4-PLT-28), so
 * moving a child into next year is one thing: student.section_id points at a
 * section of a class of next year. Nothing else changes - attendance, marks
 * and bills keep the year they were written in - and the rollover board counts
 * the move with no further telling.
 *
 * The route is student_records W, the grant that may already move one child by
 * hand. Reach still applies at both ends, exactly as it does for that one
 * child: a section the caller does not reach is neither emptied nor filled.
 */
@Injectable()
export class PromotionsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly scope: ScopeService,
    private readonly permissions: PermissionService,
  ) {}

  /**
   * Whether this person may read who owes what.
   *
   * Promotion is a student_records grant and fees are not: a registrar who may
   * move children has not thereby been told which families are behind. Unscoped,
   * so a parent grant's sight of their own child's bill does not answer for the
   * whole class.
   */
  private async seesFees(tenantId: string, userId: string): Promise<boolean> {
    const access = await this.permissions.accessTo({
      tenantId,
      userId,
      module: 'invoicing_payments',
      unscoped: true,
    });
    return access !== null;
  }

  async board(
    tenantId: string,
    userId: string,
    yearRaw: string | undefined,
    now: Date = new Date(),
  ): Promise<PromotionBoard> {
    const year = yearRaw ?? academicYearOf(now);
    if ((Number(year.slice(0, 4)) + 1) % 100 !== Number(year.slice(5))) {
      throw new BadRequestException('year is an academic year, as 2026-27.');
    }
    const nextYear = nextYearOf(year);
    const [reach, fees] = await Promise.all([
      this.scope.studentScope(tenantId, userId),
      this.seesFees(tenantId, userId),
    ]);

    return this.db.withTenant(tenantId, async (client) => {
      const { rows } = await client.query<SectionRow>(
        `${SECTIONS}
          WHERE c.academic_year = ANY($1::text[])
          ORDER BY c.ordinal, c.name, sec.name`,
        [[year, nextYear]],
      );
      // A retired section is no place to send a child, but children still sitting
      // in one of this year's have to be able to leave it.
      const reached = rows.filter(
        (row) => within(reach, row) && (row.active || (row.academic_year === year && Number(row.children) > 0)),
      );

      const years = await client.query<{ academic_year: string }>(
        'SELECT DISTINCT academic_year FROM class ORDER BY academic_year DESC',
      );

      const owingByClass = new Map<string, number>();
      const closingSections = reached.filter((r) => r.academic_year === year).map((r) => r.id);
      if (fees && closingSections.length) {
        const owing = await client.query<{ class_id: string; children: string }>(
          `SELECT sec.class_id, count(DISTINCT st.id) AS children
             FROM student st
             JOIN section sec ON sec.id = st.section_id
             JOIN invoice i ON i.student_id = st.id
            WHERE st.section_id = ANY($1::uuid[]) AND st.status = 'enrolled'
              AND i.academic_year = $2 AND i.status IN ('issued', 'part_paid')
            GROUP BY sec.class_id`,
          [closingSections, year],
        );
        for (const row of owing.rows) owingByClass.set(row.class_id, Number(row.children));
      }

      const classesOf = (academicYear: string): PromotionClass[] => {
        const byClass = new Map<string, PromotionClass>();
        for (const row of reached) {
          if (row.academic_year !== academicYear) continue;
          let klass = byClass.get(row.class_id);
          if (!klass) {
            klass = {
              id: row.class_id,
              name: row.class_name,
              ordinal: row.ordinal,
              branchId: row.branch_id,
              branchName: row.branch_name,
              children: 0,
              owing: fees ? (owingByClass.get(row.class_id) ?? 0) : null,
              sections: [],
            };
            byClass.set(row.class_id, klass);
          }
          const children = Number(row.children);
          klass.children += children;
          klass.sections.push({
            id: row.id,
            name: row.name,
            label: labelOf(row),
            children,
            capacity: row.capacity,
          });
        }
        return [...byClass.values()];
      };

      const classes = classesOf(year);
      const nextClasses = classesOf(nextYear);
      const total = (list: PromotionClass[]) => list.reduce((n, c) => n + c.children, 0);
      return {
        year,
        nextYear,
        years: [...new Set([year, ...years.rows.map((r) => r.academic_year)])].sort().reverse(),
        waiting: total(classes),
        moved: total(nextClasses),
        owing: fees ? classes.reduce((n, c) => n + (c.owing ?? 0), 0) : null,
        classes,
        nextClasses,
      };
    });
  }

  /** The class, narrowed to the sections this person reaches. No sections: not theirs to see. */
  private async classInReach(
    client: PoolClient,
    reach: StudentScope,
    classId: string,
  ): Promise<{ sections: SectionRow[]; first: SectionRow }> {
    const { rows } = await client.query<SectionRow>(`${SECTIONS} WHERE c.id = $1 ORDER BY sec.name`, [classId]);
    const sections = rows.filter((row) => within(reach, row));
    const first = sections[0];
    // The same answer for a class at another school, one outside reach and an
    // id that names nothing: row level security has already made the first
    // of those look like the last.
    if (!first) throw new NotFoundException('No such class.');
    return { sections, first };
  }

  async children(
    tenantId: string,
    userId: string,
    classId: string,
    query: PromotionChildrenQuery,
  ): Promise<PromotionChildrenPage> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 25;
    const [reach, fees] = await Promise.all([
      this.scope.studentScope(tenantId, userId),
      this.seesFees(tenantId, userId),
    ]);

    return this.db.withTenant(tenantId, async (client) => {
      const { sections, first } = await this.classInReach(client, reach, classId);
      const ids = sections.map((s) => s.id);
      const year = first.academic_year;

      const owingRows = fees
        ? (
            await client.query<{ student_id: string }>(
              `SELECT DISTINCT st.id AS student_id
                 FROM student st JOIN invoice i ON i.student_id = st.id
                WHERE st.section_id = ANY($1::uuid[]) AND st.status = 'enrolled'
                  AND i.academic_year = $2 AND i.status IN ('issued', 'part_paid')`,
              [ids, year],
            )
          ).rows
        : [];

      const where = [`st.section_id = ANY($1::uuid[])`, `st.status = 'enrolled'`];
      const params: unknown[] = [ids];
      if (query.sectionId) {
        params.push(query.sectionId);
        where.push(`st.section_id = $${params.length}`);
      }
      if (query.q?.trim()) {
        params.push(`%${query.q.trim().replace(/[\\%_]/g, '\\$&')}%`);
        where.push(`(st.full_name ILIKE $${params.length} OR st.admission_no ILIKE $${params.length})`);
      }
      // Someone who may not read fees gets an empty list here, never the answer
      // to who owes.
      if (query.owing) {
        params.push(owingRows.map((r) => r.student_id));
        where.push(`st.id = ANY($${params.length}::uuid[])`);
      }
      const clause = where.join(' AND ');

      const total = await client.query<{ n: string }>(`SELECT count(*) AS n FROM student st WHERE ${clause}`, params);
      params.push(year);
      const yearAt = params.length;
      params.push(pageSize, (page - 1) * pageSize);
      const { rows } = await client.query<{
        id: string;
        admission_no: string;
        full_name: string;
        section_id: string;
        owing: string | null;
      }>(
        `SELECT st.id, st.admission_no, st.full_name, st.section_id,
                (SELECT sum(i.net_paise - i.paid_paise) FROM invoice i
                  WHERE i.student_id = st.id AND i.academic_year = $${yearAt}
                    AND i.status IN ('issued', 'part_paid')) AS owing
           FROM student st
          WHERE ${clause}
          ORDER BY st.full_name, st.id
          LIMIT $${yearAt + 1} OFFSET $${yearAt + 2}`,
        params,
      );
      const labels = new Map(sections.map((s) => [s.id, labelOf(s)]));
      return {
        items: rows.map((r) => ({
          id: r.id,
          admissionNo: r.admission_no,
          fullName: r.full_name,
          sectionId: r.section_id,
          sectionLabel: labels.get(r.section_id) ?? '',
          owingPaise: fees ? Number(r.owing ?? 0) : null,
        })),
        total: Number(total.rows[0]?.n ?? 0),
        page,
        pageSize,
        owingIds: owingRows.map((r) => r.student_id),
      };
    });
  }

  /**
   * Everything that can be wrong with a plan, and what it comes to.
   *
   * `lock` is the move: the children and the sections they are going to are held
   * until the transaction ends, so two people promoting at once cannot both
   * fill the last seats, and the second finds the children gone rather than
   * moving them twice.
   */
  private async plan(client: PoolClient, reach: StudentScope, body: PromotionPlanBody, lock: boolean) {
    const froms = new Set<string>();
    for (const m of body.mappings) {
      if (froms.has(m.fromSectionId)) {
        throw new UnprocessableEntityException('A section can only go to one place. One is mapped twice.');
      }
      froms.add(m.fromSectionId);
    }
    const holds = new Set(body.holdBack.map((h) => h.studentId));
    if (holds.size !== body.holdBack.length) {
      throw new UnprocessableEntityException('A child is held back twice.');
    }

    const { sections, first } = await this.classInReach(client, reach, body.classId);
    const year = first.academic_year;
    const nextYear = nextYearOf(year);
    const own = new Map(sections.map((s) => [s.id, s]));

    const toIds = [...new Set(body.mappings.map((m) => m.toSectionId))].sort();
    // The seats are locked first and counted after, in a second read, so the
    // count cannot be one taken before somebody else's move committed.
    if (lock) {
      await client.query('SELECT id FROM section WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [toIds]);
    }
    const targets = await client.query<SectionRow>(`${SECTIONS} WHERE sec.id = ANY($1::uuid[])`, [toIds]);
    const targetOf = new Map(targets.rows.map((t) => [t.id, t]));

    for (const m of body.mappings) {
      const from = own.get(m.fromSectionId);
      const to = targetOf.get(m.toSectionId);
      // A section at another school, one outside reach and an id naming nothing
      // are refused alike, as they are when one child is moved by hand.
      if (!from || !to || !within(reach, to)) {
        throw new ForbiddenException('A section in this plan is not one you may move children between.');
      }
      if (to.academic_year !== nextYear) {
        throw new UnprocessableEntityException(`${labelOf(to)} is not a ${nextYear} section.`);
      }
      if (to.branch_id !== from.branch_id) {
        throw new UnprocessableEntityException(
          `${labelOf(to)} is on another campus. Moving a child to another campus is not a promotion.`,
        );
      }
      if (!to.active) throw new UnprocessableEntityException(`${labelOf(to)} has been retired.`);
    }

    const sectionIds = sections.map((s) => s.id);
    const { rows: children } = await client.query<{
      id: string;
      section_id: string;
      full_name: string;
      admission_no: string;
    }>(
      `SELECT st.id, st.section_id, st.full_name, st.admission_no
         FROM student st
        WHERE st.section_id = ANY($1::uuid[]) AND st.status = 'enrolled'
        ORDER BY st.full_name, st.id ${lock ? 'FOR UPDATE OF st' : ''}`,
      [sectionIds],
    );
    const inClass = new Set(children.map((c) => c.id));
    for (const h of body.holdBack) {
      if (!inClass.has(h.studentId)) {
        throw new UnprocessableEntityException('A child held back is not enrolled in this class.');
      }
    }
    const suspended = await client.query<{ n: string }>(
      `SELECT count(*) AS n FROM student WHERE section_id = ANY($1::uuid[]) AND status = 'suspended'`,
      [sectionIds],
    );

    const plan = planPromotion({ children, mappings: body.mappings, holdBack: body.holdBack });

    const arriving = new Map<string, number>();
    for (const m of plan.moving) arriving.set(m.to, (arriving.get(m.to) ?? 0) + 1);
    const seats = toIds.flatMap((id) => {
      const t = targetOf.get(id);
      if (!t) return [];
      const already = Number(t.children);
      const coming = arriving.get(id) ?? 0;
      return [
        {
          sectionId: id,
          label: labelOf(t),
          already,
          arriving: coming,
          capacity: t.capacity,
          over: t.capacity !== null && coming > 0 && already + coming > t.capacity,
        },
      ];
    });

    return { first, own, targetOf, children, plan, seats, year, nextYear, suspended: Number(suspended.rows[0]?.n ?? 0) };
  }

  async preview(tenantId: string, userId: string, body: PromotionPlanBody): Promise<PromotionPreview> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.db.withTenant(tenantId, async (client) => {
      const { first, own, targetOf, children, plan, seats, year, nextYear, suspended } = await this.plan(
        client,
        reach,
        body,
        false,
      );
      const label = (id: string, from: Map<string, SectionRow>) => {
        const row = from.get(id);
        return row ? labelOf(row) : '';
      };
      const moves = new Map(plan.moving.map((m) => [m.id, m]));
      const holds = new Map(plan.held.map((h) => [h.id, h]));
      const list: PromotionPreviewChild[] = children.map((c) => {
        const move = moves.get(c.id);
        const hold = holds.get(c.id);
        return {
          id: c.id,
          admissionNo: c.admission_no,
          fullName: c.full_name,
          fromLabel: label(c.section_id, own),
          toLabel: move ? label(move.to, targetOf) : null,
          outcome: move ? 'moves' : hold ? 'held' : 'stays',
          reason: hold?.reason ?? null,
        };
      });
      return {
        classId: first.class_id,
        className: first.class_name,
        year,
        nextYear,
        moving: plan.moving.length,
        held: plan.held.length,
        staying: plan.staying.length,
        suspended,
        rows: body.mappings.map((m) => ({
          fromSectionId: m.fromSectionId,
          fromLabel: label(m.fromSectionId, own),
          toSectionId: m.toSectionId,
          toLabel: label(m.toSectionId, targetOf),
          moving: plan.moving.filter((x) => x.from === m.fromSectionId).length,
          held: plan.held.filter((x) => x.from === m.fromSectionId).length,
        })),
        targets: seats,
        children: list,
        fingerprint: plan.fingerprint,
      };
    });
  }

  /**
   * The move: every child or none, and the trail in the same transaction.
   *
   * One event per child, on that child, so their own history says when they
   * went up and who sent them; one per child held back, because being kept down
   * is a decision about a child and somebody will ask whose; and one on the
   * class that says what the whole thing was. Notes and fee figures stay out.
   *
   * A replay is safe: the children have gone, the fingerprint no longer matches,
   * and nothing happens twice.
   */
  async move(tenantId: string, userId: string, body: PromotionMoveBody): Promise<PromotionResult> {
    const reach = await this.scope.studentScope(tenantId, userId);
    return this.db.mutate(async (client, audit) => {
      const { first, own, targetOf, plan, seats, year, nextYear } = await this.plan(client, reach, body, true);

      if (plan.fingerprint !== body.fingerprint) {
        throw new ConflictException(
          'This class has changed since the preview, so nothing was moved. Preview it again.',
        );
      }
      if (plan.moving.length === 0) {
        throw new UnprocessableEntityException('Nobody in this plan would move.');
      }
      const over = seats.filter((s) => s.over);
      if (over.length) {
        throw new UnprocessableEntityException(
          `${over.map((s) => `${s.label} would hold ${s.already + s.arriving} with ${s.capacity} seats`).join('; ')}. Nothing was moved.`,
        );
      }

      await client.query(
        `UPDATE student st
            SET section_id = m.to_section
           FROM unnest($1::uuid[], $2::uuid[]) AS m(id, to_section)
          WHERE st.id = m.id`,
        [plan.moving.map((m) => m.id), plan.moving.map((m) => m.to)],
      );

      const branchId = first.branch_id;
      const name = (id: string, from: Map<string, SectionRow>) => {
        const row = from.get(id);
        return row ? labelOf(row) : '';
      };
      for (const m of plan.moving) {
        audit({
          action: 'student.promoted',
          entityType: 'student',
          entityId: m.id,
          branchId,
          summary: `Promoted from ${name(m.from, own)} to ${name(m.to, targetOf)}`,
          before: { sectionId: m.from, section: name(m.from, own), academicYear: year },
          after: { sectionId: m.to, section: name(m.to, targetOf), academicYear: nextYear },
        });
      }
      for (const h of plan.held) {
        audit({
          action: 'student.held_back',
          entityType: 'student',
          entityId: h.id,
          branchId,
          summary: `Stays in ${name(h.from, own)} for now`,
          reason: HOLD_WORDS[h.reason],
          after: { sectionId: h.from, section: name(h.from, own), academicYear: year, hold: h.reason },
        });
      }
      audit({
        action: 'class.promoted',
        entityType: 'class',
        entityId: first.class_id,
        branchId,
        summary: `${first.class_name} ${year}: ${plan.moving.length} moved to ${nextYear}, ${plan.held.length} held back, ${plan.staying.length} left in unmapped sections`,
        after: {
          year,
          nextYear,
          moved: plan.moving.length,
          held: plan.held.length,
          staying: plan.staying.length,
          mappings: body.mappings,
        },
      });

      return {
        classId: first.class_id,
        className: first.class_name,
        nextYear,
        moved: plan.moving.length,
        held: plan.held.length,
        staying: plan.staying.length,
      };
    });
  }
}
