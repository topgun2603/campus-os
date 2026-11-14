import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { rupees } from '../finance/finance.service';
import type { PoolClient } from 'pg';
import type {
  ActivateStructures,
  ActivatedStructure,
  AmendFeeStructure,
  Audience,
  PupilStructures,
  StructureSection,
  CreateFeeHead,
  DuplicateStructure,
  CreateFeeStructure,
  FeeHead,
  FeeStructure,
  FeeStructureDecision,
  FeeStructureDetail,
  FeeStructureQuery,
  PriceableClass,
  SetLines,
  SkippedStructure,
  StructuresActivated,
} from './fees.dto';

/**
 * What a school decided to charge.
 *
 * One rule runs through all of it and it is not enforced here: a
 * structure that has raised an invoice cannot be edited. Changing the
 * plan under a bill already sent is how a family receives two different
 * demands for one term, and the service reads the invoice count rather
 * than trusting a status somebody could have set by hand.
 */
@Injectable()
export class FeesService {
  constructor(private readonly db: DatabaseService) {}

  // ----------------------------------------------------------- the heads

  /**
   * The heads a fee slip may be made of.
   *
   * `inUse` travels with each one because renaming a head that nothing
   * charges is free, and renaming one that half the school is billed
   * under is a decision. The screen needs to tell them apart before it
   * offers the button.
   */
  async heads(): Promise<FeeHead[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        key: string;
        name: string;
        concessionable: boolean;
        ordinal: number;
        in_use: boolean;
      }>(
        `SELECT h.id, h.key, h.name, h.concessionable, h.ordinal,
                EXISTS (SELECT 1 FROM fee_structure_line l WHERE l.fee_head_id = h.id) AS in_use
           FROM fee_head h
          ORDER BY h.ordinal, h.name`,
      );
      return rows.map((r) => ({
        id: r.id,
        key: r.key,
        name: r.name,
        concessionable: r.concessionable,
        ordinal: r.ordinal,
        inUse: r.in_use,
      }));
    });
  }

  async addHead(body: CreateFeeHead): Promise<FeeHead[]> {
    await this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO fee_head (tenant_id, key, name, concessionable, ordinal)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4)
           RETURNING id`,
          [body.key, body.name, body.concessionable ?? true, body.ordinal ?? 0],
        );
        audit({
          action: 'fee.head_added',
          entityType: 'fee_head',
          entityId: rows[0]?.id,
          summary: `${body.name} (${body.key})`,
          after: { key: body.key, name: body.name },
        });
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_head_key_unique') {
          throw new ConflictException(
            `There is already a head called ${body.key}. A key is the thing reports join ` +
              'on across years, so it is not reused.',
          );
        }
        throw error;
      }
    });
    return this.heads();
  }

  // -------------------------------------------------------- the classes

  /**
   * The classes a structure can be written for.
   *
   * Behind `fee_structure` rather than reusing `GET /v1/classes`, which
   * is behind `student_records` and narrowed to the classes holding a
   * child the caller may read. A bursar may read no child at all and
   * still has to price Grade 6.
   *
   * `priced` travels with each one so a picker can grey out what would
   * only come back a 409.
   */
  async classes(): Promise<PriceableClass[]> {
    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<{
        id: string;
        name: string;
        academic_year: string;
        branch_id: string;
        branch_name: string;
        ordinal: number;
        priced: boolean;
      }>(
        `SELECT c.id, c.name, c.academic_year, c.branch_id, b.name AS branch_name, c.ordinal,
                EXISTS (SELECT 1 FROM fee_structure s WHERE s.class_id = c.id) AS priced
           FROM class c
           JOIN branch b ON b.id = c.branch_id
          ORDER BY c.academic_year DESC, b.name, c.ordinal, c.name`,
      );
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        academicYear: r.academic_year,
        branchId: r.branch_id,
        branchName: r.branch_name,
        ordinal: r.ordinal,
        priced: r.priced,
      }));
    });
  }

  // ------------------------------------------------------ the structures

  async list(query: FeeStructureQuery): Promise<FeeStructure[]> {
    const params: unknown[] = [];
    const clauses: string[] = [];
    if (query.branchId) {
      params.push(query.branchId);
      clauses.push(`s.branch_id = $${params.length}`);
    }
    if (query.academicYear) {
      params.push(query.academicYear);
      clauses.push(`s.academic_year = $${params.length}`);
    }
    if (query.status) {
      params.push(query.status);
      clauses.push(`s.status = $${params.length}`);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    return this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<StructureRow>(
        `${STRUCTURE_SELECT} ${where}
          GROUP BY s.id, c.name, c.ordinal
          /*
           * The school's own order, not the alphabet.
           *
           * class.ordinal exists for exactly this: "Class 10" sorts before
           * "Class 2" and no school lists them that way. Sorting by name put
           * Class 1, 10, 11, 12, 2 down the screen, which is the ordering
           * the column was added to prevent.
           *
           * The campus default has no class and so no ordinal, and it goes
           * first - it is the rule the named classes are exceptions to.
           */
          ORDER BY s.academic_year DESC, c.ordinal NULLS FIRST, c.name, s.name`,
        params,
      );
      return rows.map(toStructure);
    });
  }

  async get(id: string): Promise<FeeStructureDetail> {
    const structure = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<StructureRow>(
        `${STRUCTURE_SELECT} WHERE s.id = $1 GROUP BY s.id, c.name, c.ordinal`,
        [id],
      );
      return rows[0];
    });
    if (!structure) throw new NotFoundException('No such fee structure.');

    const lines = await this.db.withCurrentTenant(async (client) => {
      const { rows } = await client.query<LineRow>(
        `SELECT l.id, l.fee_head_id, h.key, h.name, l.instalment_no, l.amount_paise,
                l.due_on::text
           FROM fee_structure_line l
           JOIN fee_head h ON h.id = l.fee_head_id
          WHERE l.structure_id = $1
          ORDER BY l.instalment_no, h.ordinal, h.name`,
        [id],
      );
      return rows;
    });

    return { ...toStructure(structure), lines: lines.map(toLine) };
  }

  async create(body: CreateFeeStructure): Promise<FeeStructureDetail> {
    const sectionIds = body.sectionIds ?? [];
    if (sectionIds.length > 0 && !body.classId) {
      throw new UnprocessableEntityException(
        'Sections narrow a class, so a structure with sections needs its class. A campus default covers every class.',
      );
    }
    const audience = body.audience ?? 'all';
    const id = await this.db.mutate(async (client, audit) => {
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO fee_structure
             (tenant_id, branch_id, academic_year, name, class_id, instalments, status, audience)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, 'draft', $6)
           RETURNING id`,
          [
            body.branchId,
            body.academicYear,
            body.name,
            body.classId ?? null,
            body.instalments ?? 1,
            audience,
          ],
        );
        const created = rows[0];
        if (!created) throw new ConflictException('The structure could not be created.');
        await setSections(client, created.id, sectionIds);

        audit({
          action: 'fee.structure_created',
          entityType: 'fee_structure',
          entityId: created.id,
          branchId: body.branchId,
          summary: `${body.name}, ${body.academicYear}`,
          after: {
            name: body.name,
            academicYear: body.academicYear,
            classId: body.classId ?? null,
            audience,
            sectionIds,
          },
        });
        return created.id;
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_structure_unique_per_class') {
          throw new ConflictException(
            'That campus already has a structure of this name for that class and year.',
          );
        }
        throw translateScope(error);
      }
    });

    return this.get(id);
  }

  /**
   * Corrects a draft's name, audience or sections (S4-API-102).
   *
   * Only a draft, for the reason the amounts are closed once in force: a
   * structure that has billed somebody must go on explaining that bill. Sent
   * sections replace the old ones; empty means the whole class.
   */
  async amend(id: string, body: AmendFeeStructure): Promise<FeeStructureDetail> {
    const structure = await this.get(id);
    if (!structure.editable) {
      throw new ConflictException(
        `This structure is ${structure.status}, so who it bills is settled. Put it back to draft first.`,
      );
    }
    if (body.sectionIds && body.sectionIds.length > 0 && !structure.classId) {
      throw new UnprocessableEntityException(
        'Sections narrow a class, and this is a campus default with no class.',
      );
    }
    await this.db.mutate(async (client, audit) => {
      try {
        await client.query(
          'UPDATE fee_structure SET name = coalesce($2, name), audience = coalesce($3, audience) WHERE id = $1',
          [id, body.name ?? null, body.audience ?? null],
        );
        if (body.sectionIds) await setSections(client, id, body.sectionIds);
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_structure_unique_per_class') {
          throw new ConflictException('That class already has a structure of this name for the year.');
        }
        throw translateScope(error);
      }
      audit({
        action: 'fee.structure_amended',
        entityType: 'fee_structure',
        entityId: id,
        branchId: structure.branchId,
        summary: `${structure.name}: ${Object.keys(body).join(', ')}`,
        before: { name: structure.name, audience: structure.audience, sectionIds: structure.sections.map((s) => s.id) },
        after: body,
      });
    });
    return this.get(id);
  }

  /**
   * The structures one pupil is billed from in a year (S4-API-102), and the
   * rule the issue run (S3-API-59) uses for every pupil.
   */
  async forPupil(studentId: string, academicYear: string): Promise<PupilStructures> {
    const resolved = await this.db.withCurrentTenant((client) => structuresFor(client, [studentId], academicYear));
    const one = resolved.get(studentId);
    if (!one) throw new NotFoundException('No such student at this school.');
    const load = async (sid: string | null) => (sid ? await this.get(sid) : null);
    const standard = await load(one.standard);
    const admission = one.newAdmission ? await load(one.admission) : null;
    const strip = (d: FeeStructureDetail | null): FeeStructure | null => {
      if (!d) return null;
      const { lines: _lines, ...rest } = d;
      return rest;
    };
    return { academicYear, newAdmission: one.newAdmission, standard: strip(standard), admission: strip(admission) };
  }

  /**
   * Replaces the lines of a structure.
   *
   * All of them, rather than one at a time. A fee structure is edited
   * as a table on a screen - three instalments down, five heads across -
   * and sending the whole grid is what makes "I removed a row"
   * expressible at all. One line at a time would need a delete endpoint
   * and a client that remembers which rows it has already sent.
   */
  async setLines(id: string, body: SetLines): Promise<FeeStructureDetail> {
    const structure = await this.get(id);
    if (!structure.editable) {
      throw new ConflictException(
        `This structure is ${structure.status} and schools are billed from it, so its ` +
          'amounts are closed. Put it back to draft if nothing has been billed yet, or ' +
          'archive it and create the next one - editing the plan under a bill that has ' +
          'gone out is how a family receives two different demands for one term.',
      );
    }

    for (const line of body.lines) {
      if (line.instalmentNo > structure.instalments) {
        throw new UnprocessableEntityException(
          `This structure has ${structure.instalments} instalments, so there is no ` +
            `instalment ${line.instalmentNo} to charge in.`,
        );
      }
    }

    await this.db.mutate(async (client, audit) => {
      const { rows: before } = await client.query<{ total: string }>(
        `SELECT coalesce(sum(amount_paise), 0)::text AS total
           FROM fee_structure_line WHERE structure_id = $1`,
        [id],
      );

      await client.query('DELETE FROM fee_structure_line WHERE structure_id = $1', [id]);

      for (const line of body.lines) {
        await client.query(
          `INSERT INTO fee_structure_line
             (tenant_id, structure_id, fee_head_id, instalment_no, amount_paise, due_on)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)`,
          [id, line.feeHeadId, line.instalmentNo, line.amountPaise, line.dueOn ?? null],
        );
      }

      const after = body.lines.reduce((sum, line) => sum + line.amountPaise, 0);
      audit({
        action: 'fee.structure_priced',
        entityType: 'fee_structure',
        entityId: id,
        summary: `${rupees(Number(before[0]?.total ?? 0))} → ${rupees(after)} a year`,
        before: { totalPaise: Number(before[0]?.total ?? 0) },
        after: { totalPaise: after, lines: body.lines.length },
      });
    });

    return this.get(id);
  }

  /**
   * Activates, archives, or puts a structure back into draft.
   *
   * Activating is what makes it billable, so it refuses an empty one:
   * a structure with no lines charges nothing, and an invoice run that
   * reads it would raise a bill for zero rupees and mark the family
   * paid.
   */
  async decide(id: string, decision: FeeStructureDecision): Promise<FeeStructureDetail> {
    const structure = await this.get(id);

    if (decision.status === 'archived' && structure.status === 'draft') {
      throw new UnprocessableEntityException(
        'A draft has never been billed from, so there is nothing to archive. Delete it, ' +
          'or leave it as a draft.',
      );
    }

    await this.db.mutate(async (client, audit) => {
      if (decision.status === 'active') {
        const refusal = await this.whyNotInForce(client, id);
        if (refusal) throw new UnprocessableEntityException(refusal);
      }
      await client.query('UPDATE fee_structure SET status = $2 WHERE id = $1', [
        id,
        decision.status,
      ]);
      audit({
        action: `fee.structure_${decision.status}`,
        entityType: 'fee_structure',
        entityId: id,
        summary: `${structure.name}: ${structure.status} → ${decision.status}`,
        before: { status: structure.status },
        after: { status: decision.status },
      });
    });

    return this.get(id);
  }

  /**
   * Puts several drafts in force at once.
   *
   * A school prices every class in an afternoon and then has fourteen
   * structures to open and press one button on each. This is that button
   * pressed fourteen times, by the same person, in one transaction: each
   * structure is still its own decision with its own audit event, and each
   * goes through the same check a single activation does, so a rule about
   * what may be in force lives in one place.
   *
   * Only drafts. Bringing back an archived structure is a different decision
   * and stays one at a time. What cannot go is reported rather than failing
   * the rest, and if nothing can go the whole request is refused.
   */
  async activateMany(body: ActivateStructures): Promise<StructuresActivated> {
    return this.db.mutate(async (client, audit) => {
      const { rows } = await client.query<{
        id: string;
        name: string;
        status: string;
        branch_id: string;
        class_name: string | null;
      }>(
        `SELECT s.id, s.name, s.status, s.branch_id, c.name AS class_name
           FROM fee_structure s
           LEFT JOIN class c ON c.id = s.class_id
          WHERE s.id = ANY($1::uuid[])
          FOR UPDATE OF s`,
        [body.ids],
      );
      const found = new Map(rows.map((r) => [r.id, r]));

      const activated: ActivatedStructure[] = [];
      const skipped: SkippedStructure[] = [];
      for (const id of body.ids) {
        const row = found.get(id);
        if (!row) {
          skipped.push({ id, name: null, reason: 'No such fee structure.' });
          continue;
        }
        const name = row.class_name ? `${row.class_name} - ${row.name}` : row.name;
        if (row.status !== 'draft') {
          skipped.push({ id, name, reason: `It is ${row.status === 'active' ? 'already in force' : row.status}, not a draft.` });
          continue;
        }
        const refusal = await this.whyNotInForce(client, id);
        if (refusal) {
          skipped.push({ id, name, reason: refusal });
          continue;
        }
        await client.query(`UPDATE fee_structure SET status = 'active' WHERE id = $1`, [id]);
        audit({
          action: 'fee.structure_active',
          entityType: 'fee_structure',
          entityId: id,
          branchId: row.branch_id,
          summary: `${row.name}: draft → active`,
          before: { status: 'draft' },
          after: { status: 'active' },
        });
        activated.push({ id, name });
      }

      if (activated.length === 0) {
        throw new UnprocessableEntityException(
          `None of these could be put in force. ${skipped.map((s) => `${s.name ?? s.id}: ${s.reason}`).join(' ')}`,
        );
      }
      return { activated, skipped };
    });
  }

  /**
   * Why a structure may not be put in force, or null if it may.
   *
   * The one place that rule lives: a single activation and a bulk one both
   * ask here, inside their own transaction.
   */
  private async whyNotInForce(client: PoolClient, id: string): Promise<string | null> {
    const { rows } = await client.query<{ lines: string }>(
      'SELECT count(*)::text AS lines FROM fee_structure_line WHERE structure_id = $1',
      [id],
    );
    if (Number(rows[0]?.lines ?? 0) === 0) {
      return 'This structure has no amounts on it yet, so activating it would bill nothing.';
    }

    /*
     * Two in force at the same level for the same pupils (S4-API-102).
     *
     * A pupil is billed by the most specific structure of each audience, so a
     * class-wide one and a stream's do not clash - the stream's wins for its
     * sections. Two of the same level do: two whole-class structures, two
     * campus defaults, or two that share a section would each claim the same
     * children, and one of them would bill them twice.
     */
    const { rows: clash } = await client.query<{ name: string; class_name: string | null; shared: string[] }>(
      `WITH me AS (
         SELECT s.id, s.branch_id, s.academic_year, s.class_id, s.audience,
                coalesce(array_agg(fs.section_id) FILTER (WHERE fs.section_id IS NOT NULL), '{}') AS sections
           FROM fee_structure s
           LEFT JOIN fee_structure_section fs ON fs.structure_id = s.id
          WHERE s.id = $1
          GROUP BY s.id
       ), other AS (
         SELECT o.id, o.name, c.name AS class_name,
                coalesce(array_agg(fs.section_id) FILTER (WHERE fs.section_id IS NOT NULL), '{}') AS sections
           FROM fee_structure o
           JOIN me ON o.branch_id = me.branch_id AND o.academic_year = me.academic_year
                  AND o.audience = me.audience AND o.class_id IS NOT DISTINCT FROM me.class_id
                  AND o.id <> me.id AND o.status = 'active'
           LEFT JOIN class c ON c.id = o.class_id
           LEFT JOIN fee_structure_section fs ON fs.structure_id = o.id
          GROUP BY o.id, c.name
       )
       SELECT other.name, other.class_name,
              ARRAY(SELECT sec.name FROM section sec
                     WHERE sec.id = ANY(other.sections) AND sec.id = ANY(me.sections) ORDER BY sec.name) AS shared
         FROM other, me
        WHERE (cardinality(other.sections) = 0 AND cardinality(me.sections) = 0)
           OR other.sections && me.sections
        LIMIT 1`,
      [id],
    );
    const hit = clash[0];
    if (hit) {
      const covering = hit.shared.length ? `section ${hit.shared.join(', ')}` : hit.class_name ? `all of ${hit.class_name}` : 'the campus';
      return (
        `"${hit.name}" is already in force for ${covering} this year, for the same pupils. Two would bill ` +
        'them twice. Archive it first, or give this one different sections.'
      );
    }
    return null;
  }

  /**
   * Copies a structure onto another class.
   *
   * A school prices Grade 2 as Grade 1 plus a bit, and the way that
   * gets entered today is by retyping the whole grid - ten classes,
   * ten grids, and one of them will have a digit wrong. This copies
   * the amounts and leaves the copy a draft, because a duplicate
   * nobody has looked at is not a price anybody agreed to.
   *
   * `upliftPercent` rounds to the rupee rather than the paisa. A fee
   * of 16,000 plus five per cent is 16,800, and a school that saw
   * 16,800.00 would wonder what the zeros were for.
   */
  async duplicate(id: string, body: DuplicateStructure): Promise<FeeStructureDetail> {
    const source = await this.get(id);

    const copyId = await this.db.mutate(async (client, audit) => {
      let created: string | undefined;
      try {
        const { rows } = await client.query<{ id: string }>(
          // The audience travels with the amounts; sections do not, because
          // they belong to the source's class (S4-API-102).
          `INSERT INTO fee_structure
             (tenant_id, branch_id, academic_year, name, class_id, instalments, status, audience)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5, 'draft', $6)
           RETURNING id`,
          [
            source.branchId,
            source.academicYear,
            body.name ?? source.name,
            body.classId,
            source.instalments,
            source.audience,
          ],
        );
        created = rows[0]?.id;
      } catch (error) {
        if ((error as { constraint?: string }).constraint === 'fee_structure_unique_per_class') {
          throw new ConflictException(
            'That class already has a structure of this name for the year. Give the copy ' +
              'its own name.',
          );
        }
        throw error;
      }
      if (!created) throw new ConflictException('The copy could not be created.');

      const uplift = 1 + (body.upliftPercent ?? 0) / 100;
      for (const line of source.lines) {
        // To the rupee: a fee with paise in it is a fee somebody has
        // to explain.
        const amount = Math.max(0, Math.round((line.amountPaise * uplift) / 100) * 100);
        await client.query(
          `INSERT INTO fee_structure_line
             (tenant_id, structure_id, fee_head_id, instalment_no, amount_paise, due_on)
           VALUES (app_current_tenant_id(), $1, $2, $3, $4, $5)`,
          [created, line.feeHeadId, line.instalmentNo, amount, line.dueOn],
        );
      }

      audit({
        action: 'fee.structure_duplicated',
        entityType: 'fee_structure',
        entityId: created,
        branchId: source.branchId,
        summary: `Copied from ${source.name}${body.upliftPercent ? ` with ${body.upliftPercent}% added` : ''}`,
        before: { from: id, name: source.name },
        after: { classId: body.classId, lines: source.lines.length },
      });

      return created;
    });

    return this.get(copyId);
  }

  /**
   * Deletes a structure outright.
   *
   * S2-WEB-07 left this out because archiving was the only safe
   * answer then. It is safe for a draft: a draft has never been
   * billed from - that is what draft means here - so nothing points
   * at it and nothing becomes unexplainable. Anything else is
   * refused, and archiving is still the answer.
   */
  async remove(id: string): Promise<void> {
    const structure = await this.get(id);

    if (structure.status !== 'draft') {
      throw new ConflictException(
        `This structure is ${structure.status}. A school may have been billed from it, so ` +
          'it is archived rather than deleted - that keeps every invoice it raised ' +
          'explainable.',
      );
    }

    await this.db.mutate(async (client, audit) => {
      // The lines go with it: the foreign key cascades, and a line
      // without a structure is an amount belonging to nothing.
      await client.query('DELETE FROM fee_structure WHERE id = $1', [id]);
      audit({
        action: 'fee.structure_removed',
        entityType: 'fee_structure',
        entityId: id,
        summary: `${structure.name} (${structure.total} a year), never billed from`,
        before: { name: structure.name, totalPaise: structure.totalPaise },
      });
    });
  }
}

/*
 * Editable means draft, and that is a compromise worth naming.
 *
 * 0011 says a structure is frozen "once it has raised an invoice", and
 * an invoice cannot say which structure raised it - there is no column
 * for it, because nothing builds the invoice run yet. Counting the
 * campus's invoices for the year instead would freeze every structure
 * the moment one family was billed for anything, which is worse than
 * blunt: it would be wrong in a way a school would notice immediately
 * and could not work around.
 *
 * So the status carries it. A school activates a structure when it is
 * ready to bill from it, and activating is the decision that closes it
 * to editing. When the invoice run is built it should write the
 * structure onto each invoice, and then this becomes the fact it was
 * meant to be.
 */
/*
 * The heads come back with the list, as names.
 *
 * A row on the fee structure screen shows what a class is charged FOR -
 * tuition, transport, lab - beside what it comes to, and that is the
 * thing somebody scans the list for. Fetching it per row would be
 * fifteen requests to draw one table; aggregating it in the outer
 * GROUP BY would force the order to follow the name, because
 * `array_agg(DISTINCT x ORDER BY y)` is not a thing Postgres allows.
 * A correlated subquery keeps the school's own ordinal order, which is
 * the order its fee slip prints in.
 */
const STRUCTURE_SELECT = `
  SELECT s.id, s.branch_id, s.academic_year, s.name, s.class_id, c.name AS class_name,
         s.instalments, s.status, s.audience,
         (SELECT coalesce(json_agg(json_build_object('id', sec.id, 'name', sec.name) ORDER BY sec.name), '[]')
            FROM fee_structure_section fs
            JOIN section sec ON sec.id = fs.section_id
           WHERE fs.structure_id = s.id) AS sections,
         coalesce(sum(l.amount_paise), 0)::text AS total_paise,
         (SELECT coalesce(array_agg(x.name ORDER BY x.ordinal, x.name), '{}')
            FROM (SELECT DISTINCT h.name, h.ordinal
                    FROM fee_structure_line l2
                    JOIN fee_head h ON h.id = l2.fee_head_id
                   WHERE l2.structure_id = s.id) x) AS heads
    FROM fee_structure s
    LEFT JOIN fee_structure_line l ON l.structure_id = s.id
    LEFT JOIN class c ON c.id = s.class_id`;

interface StructureRow {
  id: string;
  branch_id: string;
  academic_year: string;
  name: string;
  class_id: string | null;
  class_name: string | null;
  instalments: number;
  status: string;
  audience: Audience;
  sections: StructureSection[];
  total_paise: string;
  heads: string[];
}

function toStructure(row: StructureRow): FeeStructure {
  const total = Number(row.total_paise);
  return {
    id: row.id,
    audience: row.audience,
    sections: row.sections,
    branchId: row.branch_id,
    academicYear: row.academic_year,
    name: row.name,
    classId: row.class_id,
    className: row.class_name,
    instalments: row.instalments,
    status: row.status,
    totalPaise: total,
    total: rupees(total),
    heads: row.heads,
    editable: row.status === 'draft',
  };
}

interface LineRow {
  id: string;
  fee_head_id: string;
  key: string;
  name: string;
  instalment_no: number;
  amount_paise: string;
  due_on: string | null;
}

function toLine(row: LineRow) {
  const paise = Number(row.amount_paise);
  return {
    id: row.id,
    feeHeadId: row.fee_head_id,
    head: row.key,
    label: row.name,
    instalmentNo: row.instalment_no,
    amountPaise: paise,
    amount: rupees(paise),
    dueOn: row.due_on,
  };
}

/** Replaces a structure's sections; none means its whole class (S4-API-102). */
async function setSections(client: PoolClient, structureId: string, sectionIds: readonly string[]): Promise<void> {
  await client.query('DELETE FROM fee_structure_section WHERE structure_id = $1', [structureId]);
  for (const sectionId of sectionIds) {
    await client.query(
      `INSERT INTO fee_structure_section (tenant_id, structure_id, section_id)
       VALUES (app_current_tenant_id(), $1, $2)`,
      [structureId, sectionId],
    );
  }
}

/** The database's refusals about sections, in words. */
function translateScope(error: unknown): unknown {
  const e = error as { message?: string; constraint?: string };
  if ((e.message ?? '').includes('fee_structure_section_in_class') || e.constraint === 'fee_structure_section_section_same_tenant') {
    return new UnprocessableEntityException('Every section must be a section of this structure’s own class.');
  }
  return error;
}

/** Which structures bill one pupil: by id, and whether the admission one applies. */
export interface PupilStructureIds {
  standard: string | null;
  admission: string | null;
  newAdmission: boolean;
}

/**
 * Which structures in force bill each pupil in a year (S4-API-102).
 *
 * For each audience, the most specific that covers them: one naming their
 * section, else their class's whole-class one, else the campus default.
 * whyNotInForce keeps it to one per level, so "most specific" is never a tie.
 * A pupil is a new admission when admitted_on falls in the year, 1 April to
 * 31 March; a null admitted_on never is, so a roster imported without dates
 * is not billed an admission fee. A pupil with no section is covered only by
 * the campus default.
 *
 * The one statement the issue run (S3-API-59) reads too, so what the screen
 * shows a pupil is billed from is what they are billed from.
 */
export async function structuresFor(
  client: PoolClient,
  studentIds: readonly string[],
  academicYear: string,
): Promise<Map<string, PupilStructureIds>> {
  const { rows } = await client.query<{
    student_id: string;
    new_admission: boolean;
    standard: string | null;
    admission: string | null;
  }>(
    `WITH pupil AS (
       SELECT st.id, st.branch_id, st.section_id, sec.class_id,
              coalesce(st.admitted_on >= make_date(left($2, 4)::int, 4, 1)
                       AND st.admitted_on < make_date(left($2, 4)::int + 1, 4, 1), false) AS new_admission
         FROM student st
         LEFT JOIN section sec ON sec.id = st.section_id
        WHERE st.id = ANY($1::uuid[])
     ), fit AS (
       SELECT p.id AS student_id, s.id AS structure_id, s.audience,
              CASE WHEN EXISTS (SELECT 1 FROM fee_structure_section fs WHERE fs.structure_id = s.id) THEN 3
                   WHEN s.class_id IS NOT NULL THEN 2 ELSE 1 END AS level
         FROM pupil p
         JOIN fee_structure s
           ON s.branch_id = p.branch_id AND s.academic_year = $2 AND s.status = 'active'
          AND (s.class_id IS NULL OR s.class_id = p.class_id)
        WHERE NOT EXISTS (SELECT 1 FROM fee_structure_section fs WHERE fs.structure_id = s.id)
           OR EXISTS (SELECT 1 FROM fee_structure_section fs WHERE fs.structure_id = s.id AND fs.section_id = p.section_id)
     ), best AS (
       SELECT DISTINCT ON (student_id, audience) student_id, audience, structure_id
         FROM fit ORDER BY student_id, audience, level DESC
     )
     SELECT p.id AS student_id, p.new_admission,
            (SELECT structure_id FROM best b WHERE b.student_id = p.id AND b.audience = 'all') AS standard,
            (SELECT structure_id FROM best b WHERE b.student_id = p.id AND b.audience = 'new_admissions') AS admission
       FROM pupil p`,
    [studentIds, academicYear],
  );
  return new Map(
    rows.map((r) => [
      r.student_id,
      { standard: r.standard, admission: r.new_admission ? r.admission : null, newAdmission: r.new_admission },
    ]),
  );
}
